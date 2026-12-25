import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as priorityEvaluation from '../lib/priority-evaluation.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const WEBHOOK_SECRET = 'whsec_test_priority_webhook_n260';

function signedWebhookRequest(event, secret = WEBHOOK_SECRET) {
  const payload = Buffer.from(JSON.stringify(event), 'utf8');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), payload]))
    .digest('hex');
  return new Request('https://benchmarkheaven.com/api/priority-evaluation/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': `t=${timestamp},v1=${sig}`,
    },
    body: payload,
  });
}

async function loadWebhookRoute({
  recordPaidCheckout = async () => 'recorded',
  recordUnpaidCheckoutExpiry = async () => false,
  errors = [],
} = {}) {
  const routeUrl = new URL('../app/api/priority-evaluation/webhook/route.ts', import.meta.url);
  const source = await readFile(routeUrl, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const substitutions = {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { 'content-type': 'application/json', ...(init.headers || {}) },
        }),
      },
    },
    '../../../../lib/priority-evaluation-db': {
      recordPaidCheckout,
      recordUnpaidCheckoutExpiry,
    },
    '../../../../lib/priority-evaluation.mjs': priorityEvaluation,
  };
  const mod = { exports: {} };
  const fakeConsole = {
    ...console,
    error: (...args) => errors.push(args.map((a) => String(a)).join(' ')),
  };
  runInNewContext(
    outputText,
    {
      module: mod,
      exports: mod.exports,
      require: (name) => substitutions[name] ?? require(name),
      Buffer,
      process: {
        ...process,
        env: {
          ...process.env,
          STRIPE_MODE: 'live',
          STRIPE_LIVE_WEBHOOK_SECRET: WEBHOOK_SECRET,
        },
      },
      console: fakeConsole,
      Response,
      Request,
      URL,
      Uint8Array,
    },
    { filename: 'app/api/priority-evaluation/webhook/route.ts' },
  );
  return mod.exports;
}

test('N260: foreign checkout.session.completed events (System1 card setup, PDFMint subscription, other payment) return 200 ignored', async () => {
  const paidCalls = [];
  const errors = [];
  const { POST } = await loadWebhookRoute({
    recordPaidCheckout: async (arg) => { paidCalls.push(arg); return 'recorded'; },
    errors,
  });
  const now = Math.floor(Date.now() / 1000);

  // Real shape 1: System1 card setup checkout (mode: 'setup', no priority_request_id)
  const system1SetupEvent = {
    id: 'evt_1System1SetupForeign01',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: true,
    created: now,
    data: {
      object: {
        id: 'cs_live_a1System1Setup01',
        object: 'checkout.session',
        mode: 'setup',
        status: 'complete',
        payment_status: 'no_payment_required',
        client_reference_id: null,
        customer: 'cus_System1Customer01',
        setup_intent: 'seti_1System1Setup01',
        metadata: {
          product: 'system1',
          user_id: 'usr_12345',
          purpose: 'billing_card_setup',
        },
      },
    },
  };

  // Real shape 2: PDFMint subscription checkout (mode: 'subscription', no priority_request_id)
  const pdfmintSubscriptionEvent = {
    id: 'evt_1PdfmintSubForeign02',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: true,
    created: now,
    data: {
      object: {
        id: 'cs_live_a1PdfmintSub02',
        object: 'checkout.session',
        mode: 'subscription',
        status: 'complete',
        payment_status: 'paid',
        client_reference_id: 'pdfmint_org_99',
        subscription: 'sub_1Pdfmint02',
        metadata: {
          product: 'pdfmint',
          plan: 'starter_monthly',
        },
      },
    },
  };

  // Real shape 3: Foreign one-time payment with empty metadata
  const foreignPaymentEvent = {
    id: 'evt_1OtherPaymentForeign03',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: true,
    created: now,
    data: {
      object: {
        id: 'cs_live_a1OtherPay03',
        object: 'checkout.session',
        mode: 'payment',
        status: 'complete',
        payment_status: 'paid',
        client_reference_id: null,
        metadata: {},
      },
    },
  };

  for (const event of [system1SetupEvent, pdfmintSubscriptionEvent, foreignPaymentEvent]) {
    const res = await POST(signedWebhookRequest(event));
    assert.equal(res.status, 200, `${event.id} must return 200`);
    assert.deepEqual(await res.json(), { received: true, ignored: true }, `${event.id} must be ignored`);
  }
  assert.equal(paidCalls.length, 0, 'foreign events must never reach recordPaidCheckout');
  assert.equal(errors.length, 0, 'foreign events must not log webhook errors');
});

test('N260: checkout.session.completed with our offer metadata but missing priority_request_id still returns 400 and logs', async () => {
  const paidCalls = [];
  const errors = [];
  const { POST } = await loadWebhookRoute({
    recordPaidCheckout: async (arg) => { paidCalls.push(arg); return 'recorded'; },
    errors,
  });
  const now = Math.floor(Date.now() / 1000);

  for (const [label, metadata] of [
    ['ranked offer', { jevbench_ranked_offer: 'a'.repeat(64), benchmarks: 'jevbench' }],
    ['scores-only offer', { jevbench_scores_only_offer: 'b'.repeat(64), benchmarks: 'jevbench' }],
    ['empty request id', { priority_request_id: '' }],
  ]) {
    const res = await POST(signedWebhookRequest({
      id: `evt_1MissingRef_${label.replace(/\W+/g, '_')}`,
      object: 'event',
      type: 'checkout.session.completed',
      livemode: true,
      created: now,
      data: {
        object: {
          id: 'cs_live_broken_our_checkout',
          object: 'checkout.session',
          mode: 'payment',
          status: 'complete',
          payment_status: 'paid',
          metadata,
        },
      },
    }));
    assert.equal(res.status, 400, `${label} must return 400`);
    assert.deepEqual(await res.json(), { error: 'Missing request reference.' });
  }
  assert.equal(paidCalls.length, 0);
  assert.equal(errors.length, 3, 'each malformed priority checkout must log an error');
});

test('N260: valid priority checkout.session.completed with priority_request_id is recorded normally', async () => {
  const paidCalls = [];
  const { POST } = await loadWebhookRoute({
    recordPaidCheckout: async (arg) => { paidCalls.push(arg); return 'recorded'; },
  });
  const now = Math.floor(Date.now() / 1000);
  const reqId = '11111111-2222-4333-8444-555555555555';

  const res = await POST(signedWebhookRequest({
    id: 'evt_1ValidPriority01',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: true,
    created: now,
    data: {
      object: {
        id: 'cs_live_valid_priority_01',
        object: 'checkout.session',
        mode: 'payment',
        status: 'complete',
        payment_status: 'paid',
        client_reference_id: reqId,
        metadata: {
          priority_request_id: reqId,
          benchmarks: 'jevbench',
          visibility: 'public',
          jevbench_ranked_offer: 'c'.repeat(64),
        },
      },
    },
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { received: true, result: 'recorded' });
  assert.equal(paidCalls.length, 1);
  assert.equal(paidCalls[0].requestId, reqId);
});
