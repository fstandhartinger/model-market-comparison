// N183 (reliability-daily-review 4 Dec 2026): every submission type /submit offers must reach checkout exactly when the
// form shows the paid JevBench Fast Lane option, and the receipt mail must not promise a lane checkout would refuse.
// The gap this closes: API authors saw Fast Lane on /submit, but acceptedTextCheckoutOffer refused them (Inola BF38CC72,
// #116536; cause fixed by CR-931).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pe from '../lib/priority-evaluation.mjs';
import { submissionReference, textOfferCheckInput, toPriorityBody, validateModelSubmission } from '../lib/model-submission.mjs';
import { isPriorityCheckoutPaused, textOfferForSubmission } from '../lib/submission-shared.mjs';

const HOUR = 3_600_000;
const API_URL = 'https://api.example.com/v1';
// What /submit offers (components/ModelSubmissionForm.tsx): an API URL makes it api_endpoint, otherwise open_weights.
const SUBMISSION_TYPES = { open_weights: '', api_endpoint: API_URL };

// Offers as the loader produces them (same gate as production), closing ~2 h from real time.
const loaded = (offer) => offer && pe.evaluateTextEligibility({
  published_at: new Date(Date.now() - HOUR), status: 'eligible', eligible_complete_orders: 3,
  valid_until: new Date(Date.now() + 6 * HOUR), readback_sha256: 'b'.repeat(64),
  offer: { closesAt: new Date(Date.now() + 2 * HOUR).toISOString(), ...offer },
}, 0).offer;
const OFFERS = {
  'no offer': null,
  'ranked offer': { id: 'a'.repeat(64), comparisonDate: '2099-01-01' },
  'ranked offer, stray apiEndpoints': { id: 'a'.repeat(64), comparisonDate: '2099-01-01', apiEndpoints: true },
  'scores-only, flag absent': { id: 'c'.repeat(64), mode: 'scores_only' },
  'scores-only, flag false': { id: 'c'.repeat(64), mode: 'scores_only', apiEndpoints: false },
  'scores-only, apiEndpoints true': { id: 'e'.repeat(64), mode: 'scores_only', apiEndpoints: true },
};

// The body the form posts once the customer uses the offer it shows (ModelSubmissionForm send(): visibility forced public,
// rankedOfferId = offer id, scoresOnly true after the required scores-only tick), then the route's own steps:
// validateModelSubmission -> textOfferCheckInput -> acceptedTextCheckoutOffer, and toPriorityBody for the checkout.
const formBody = (offer, apiUrl) => ({
  submissionId: randomUUID(), formToken: 'x', modelName: 'Example Jev', githubUrl: 'https://github.com/example/jev', huggingfaceUrl: '',
  apiUrl, apiKey: '', description: '', email: 'author@example.com', xHandle: '', benchmarks: ['jevbench'], followup: '',
  fastLane: true, pricingTier: 'api_or_small_open', visibility: 'public', rankedOfferId: offer.id,
  ...(offer.mode === 'scores_only' ? { scoresOnly: true } : {}), termsAccepted: true, apiPublic: Boolean(apiUrl.trim()), website: '',
});
function routeView(claiming, offer, apiUrl) {
  const body = formBody(offer, apiUrl);
  const validated = validateModelSubmission(body);
  assert.equal(validated.ok, true, validated.error);
  const input = textOfferCheckInput(validated.value, body);
  return { v: validated.value, input, admitted: Boolean(pe.acceptedTextCheckoutOffer(input, claiming)) };
}

function formView(claiming, apiUrl) {
  const shown = textOfferForSubmission(pe.currentTextCheckoutOffer(claiming), { benchmarks: ['jevbench'], apiUrl });
  return { shown, enabled: !isPriorityCheckoutPaused(['jevbench'], Boolean(shown)) };
}

async function reachesStripe(claiming, { v, input }) {
  const submission = pe.validatePrioritySubmission({ ...toPriorityBody(v, submissionReference(v.submissionId)), rankedOfferId: input.rankedOfferId, scoresOnly: input.scoresOnly });
  assert.equal(submission.ok, true, submission.error);
  const stripe = [];
  const r = await pe.startPriorityCheckout({
    submission: submission.value, stripeMode: 'test', stripeKey: 'sk_test_unit_only', origin: 'https://benchmarkheaven.com', requestId: 'r',
    loadTextOffer: async () => claiming,
    prepareRequest: async () => ({ id: 'row1', checkoutUrl: null }),
    createSession: async (x) => { stripe.push(x); return { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }; },
    saveSession: async () => {}, markFailed: async () => {}, beginDispatch: async () => true, abandonBeforeDispatch: async () => true,
    isConflict: () => false, logFailure: () => {},
  });
  return r.status === 200 && stripe.length === 1;
}

test('N183: /submit shows paid JevBench Fast Lane exactly when checkout admits the submission, for every type and offer', async () => {
  const admittedCells = [];
  for (const [offerLabel, raw] of Object.entries(OFFERS)) {
    const claiming = loaded(raw);
    if (raw) assert.ok(claiming, `fixture ${offerLabel} must open the gate`);
    for (const [accessType, apiUrl] of Object.entries(SUBMISSION_TYPES)) {
      const label = `${offerLabel} / ${accessType}`;
      const { shown, enabled } = formView(claiming, apiUrl);
      // The route's predicate on the most favourable body the form could post (the shown offer, or the live offer).
      const target = shown ?? pe.currentTextCheckoutOffer(claiming);
      const route = target ? routeView(claiming, target, apiUrl) : null;
      const admitted = Boolean(route?.admitted);
      if (route) assert.equal(route.input.accessType, accessType, label);
      assert.equal(enabled, admitted, `${label}: form option ${enabled ? 'on' : 'off'} but checkout predicate ${admitted ? 'admits' : 'refuses'}`);
      // The route refuses with checkoutPaused unless the predicate admits; with it, the full checkout reaches Stripe.
      assert.equal(isPriorityCheckoutPaused(['jevbench'], admitted), !admitted, label);
      if (admitted) {
        assert.equal(await reachesStripe(claiming, route), true, `${label}: shown option must reach Stripe`);
        admittedCells.push(label);
      }
    }
  }
  // Pin the expected matrix so a silent widening or narrowing of either side also fails here.
  assert.deepEqual(admittedCells.sort(), [
    'ranked offer / open_weights', 'ranked offer, stray apiEndpoints / open_weights',
    'scores-only, apiEndpoints true / api_endpoint', 'scores-only, apiEndpoints true / open_weights',
    'scores-only, flag absent / open_weights', 'scores-only, flag false / open_weights',
  ]);
});

test('N183: an API URL typed into /submit switches the shown option off unless the offer admits API endpoints', () => {
  const off = loaded(OFFERS['scores-only, flag absent']);
  const on = loaded(OFFERS['scores-only, apiEndpoints true']);
  assert.equal(formView(off, API_URL).enabled, false);
  assert.equal(formView(off, '   ').enabled, true); // whitespace is no API URL ...
  assert.equal(routeView(off, pe.currentTextCheckoutOffer(off), '   ').admitted, true); // ... on the route either
  assert.equal(formView(on, API_URL).enabled, true);
  // Image-only submissions never depend on the text offer.
  assert.equal(textOfferForSubmission(pe.currentTextCheckoutOffer(on), { benchmarks: ['imagejevbench'], apiUrl: '' }), null);
  assert.equal(isPriorityCheckoutPaused(['imagejevbench'], false), false);
});

test('N183: the free-queue receipt never promises the JevBench text Fast Lane; it names only the ImageJevBench lane', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const template = fs.readFileSync(path.join(root, 'ops/submissions/submission-confirmation-template.txt'), 'utf8');
  assert.doesNotMatch(template, /fast lane/i, 'the template itself must not carry an unconditional Fast Lane line');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'n183-'));
  try {
    // Render through the real bridge with every live path redirected to the temp dir (nothing is sent or logged live).
    const env = { ...process.env, HOME: tmp, BH_ADD_REQUESTS: path.join(tmp, 'a.md'), BH_WATCH_DB: path.join(tmp, 'w.db'),
      BH_BRIDGE_LOG: path.join(tmp, 'b.log'), BH_BRIDGE_LOCK: path.join(tmp, 'b.lock'), BH_MAIL_TOOL: path.join(tmp, 'mail_tool.py'),
      BH_MAIL_SECRET_FILE: path.join(tmp, 'none.env'), BH_NOTIFY: path.join(tmp, 'notify') };
    const rows = {
      text_open_weights: ['jevbench'], text_api: ['jevbench'], text_audio: ['jevbench', 'audiojevbench'],
      image: ['imagejevbench'], text_image: ['jevbench', 'imagejevbench'], audio: ['audiojevbench'],
    };
    const out = execFileSync('python3', ['-B', '-c', String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
import intake_bridge as ib
rows = json.loads(sys.argv[2])
print(json.dumps({k: ib.render_confirmation({"id": "0" * 32, "submission_id": "ab12cd34", "model_name": "M", "benchmarks": b, "followup_rank": None}, 1)[1] for k, b in rows.items()}))
`, path.join(root, 'ops/submissions'), JSON.stringify(rows)], { env, encoding: 'utf8' });
    const bodies = JSON.parse(out);
    for (const [k, body] of Object.entries(bodies)) {
      const image = rows[k].includes('imagejevbench');
      assert.equal(/fast lane/i.test(body), image, `${k}: receipt names Fast Lane=${/fast lane/i.test(body)}`);
      if (image) assert.match(body, /If you need ImageJevBench results sooner, a paid fast lane is available at https:\/\/benchmarkheaven\.com\/submit/);
      assert.doesNotMatch(body, /\{\{/);
    }
    assert.deepEqual(fs.readdirSync(tmp), [], 'rendering must not write any file');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
