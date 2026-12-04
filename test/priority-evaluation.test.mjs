import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import * as priorityEvaluation from '../lib/priority-evaluation.mjs';
import { paidAtFromStripeEvent, quotePriorityEvaluation, validatePrioritySubmission, verifyStripeSignature } from '../lib/priority-evaluation.mjs';

const valid = (overrides = {}) => ({
  submissionId: randomUUID(), email: 'author@example.com', modelName: 'Example Jev',
  modelLink: 'https://huggingface.co/example/jev', codeLink: 'https://github.com/example/jev',
  accessType: 'open_weights', accessInstructions: 'Weights are public at the model link.',
  notes: '', pricingTier: 'api_or_small_open', benchmarks: ['jevbench'], visibility: 'public', termsAccepted: true,
  ...overrides,
});

test('priority pricing is per selected benchmark and in USD cents', () => {
  assert.deepEqual(quotePriorityEvaluation({ benchmarks: ['jevbench'], pricingTier: 'api_or_small_open' }), { currency: 'usd', unitAmount: 4900, quantity: 1, totalAmount: 4900 });
  assert.deepEqual(quotePriorityEvaluation({ benchmarks: ['jevbench', 'imagejevbench'], pricingTier: 'large_open_gpu' }), { currency: 'usd', unitAmount: 9900, quantity: 2, totalAmount: 19800 });
  assert.equal(quotePriorityEvaluation({ benchmarks: ['jevbench', 'jevbench'], pricingTier: 'api_or_small_open' }), null);
});

test('priority request accepts only valid fields and public/private visibility', () => {
  const parsed = validatePrioritySubmission(valid());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.quote.totalAmount, 4900);
  assert.equal(validatePrioritySubmission(valid({ visibility: 'listed-by-payment' })).ok, false);
  assert.equal(validatePrioritySubmission(valid({ termsAccepted: false })).ok, false);
  assert.equal(validatePrioritySubmission(valid({ email: 'not an email' })).ok, false);
});

test('priority request accepts long URLs and ordinary line breaks in multiline textareas', () => {
  const notes = 'Detailed release context: '.repeat(25) + '\nReference: https://example.com/results?' +
    'signal=rank&'.repeat(20) + 'final=true\nFinal line.';
  const accessInstructions = 'Weights are public.\nModel id: author/model-4b';
  const parsed = validatePrioritySubmission(valid({ notes, accessInstructions }));
  assert.ok(notes.length > 500 && notes.length <= 1200);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.notes, notes);
  assert.equal(parsed.value.accessInstructions, accessInstructions);
  assert.equal(validatePrioritySubmission(valid({ notes: 'First line.\u0000Second line.' })).ok, false);
});

const benchmarkSelections = [['jevbench'], ['imagejevbench'], ['jevbench', 'imagejevbench']];
const multilineCases = [
  ['URL query ampersands', 'https://example.com/model?revision=4.2&view=public&format=json'],
  ['single and double quotes', 'Use \'release weights\' and "model identifier".'],
  ['backticks and code fences', 'Use `author/model`.\n```sh\nmodel-run --name "author/model"\n```'],
  ['LF', 'First line.\nSecond line.\nThird line.'],
  ['CRLF', 'First line.\r\nSecond line.\r\nThird line.', 'First line.\nSecond line.\nThird line.'],
  ['CR', 'First line.\rSecond line.\rThird line.', 'First line.\nSecond line.\nThird line.'],
  ['mixed line endings', 'First.\r\nSecond.\rThird.\nFourth.', 'First.\nSecond.\nThird.\nFourth.'],
  ['tabs', 'Model:\tauthor/model\nRevision:\tv4.2'],
  ['German', 'Öffentliche Gewichte: Größe, Straße, für Köln.'],
  ['Hindi', 'सार्वजनिक मॉडल के लिए निर्देश पढ़ें।'],
  ['Chinese', '公开模型：请使用这个版本。'],
  ['emoji', 'Public model 🧠 — ready ✅ 🚀'],
  ['literal &<>', 'Compare A&B: <model> > baseline; keep &<> literally.'],
];

for (const benchmarks of benchmarkSelections) {
  const selection = benchmarks.join(' + ');

  test(`multiline content validates unchanged for ${selection} and reaches checkout if available`, async (t) => {
    for (const [name, input, expected = input] of multilineCases) {
      await t.test(name, async () => {
        const accessInstructions = `Access: ${expected}`;
        const notes = `Notes: ${expected}`;
        const parsed = validatePrioritySubmission(valid({
          benchmarks,
          accessInstructions: ` \t\r\nAccess: ${input}\r\n\t `,
          notes: ` \t\r\nNotes: ${input}\r\n\t `,
        }));
        assert.equal(parsed.ok, true, parsed.error);
        assert.equal(parsed.value.accessInstructions, accessInstructions);
        assert.equal(parsed.value.notes, notes);
        assert.deepEqual(parsed.value.benchmarks, benchmarks);
        if (benchmarks.includes('jevbench')) return;

        let preparedCount = 0;
        let createdCount = 0;
        let savedCount = 0;
        const checkoutUrl = 'https://checkout.stripe.com/c/pay/cs_test_text';
        const result = await priorityEvaluation.startPriorityCheckout({
          submission: parsed.value,
          stripeMode: 'test',
          stripeKey: 'sk_test_unit_only',
          origin: 'https://benchmarkheaven.com',
          requestId: 'request-text',
          prepareRequest: async (submission, mode) => {
            preparedCount += 1;
            assert.equal(mode, 'test');
            assert.equal(submission.accessInstructions, accessInstructions);
            assert.equal(submission.notes, notes);
            assert.deepEqual(submission.benchmarks, benchmarks);
            return { id: submission.submissionId, checkoutUrl: null };
          },
          createSession: async (input) => {
            createdCount += 1;
            assert.deepEqual(input.benchmarks, benchmarks);
            return { id: 'cs_test_text', url: checkoutUrl };
          },
          saveSession: async (id, sessionId, url) => {
            savedCount += 1;
            assert.equal(id, parsed.value.submissionId);
            assert.equal(sessionId, 'cs_test_text');
            assert.equal(url, checkoutUrl);
          },
          markFailed: async () => assert.fail('valid text must not fail checkout'),
          isConflict: () => false,
          logFailure: () => assert.fail('valid text must not log a checkout failure'),
        });
        assert.deepEqual(result, { status: 200, body: { url: checkoutUrl } });
        assert.equal(preparedCount, 1);
        assert.equal(createdCount, 1);
        assert.equal(savedCount, 1);
      });
    }
  });

  test(`multiline length boundaries apply after trimming and newline normalization for ${selection}`, () => {
    for (const [field, max] of [['accessInstructions', 800], ['notes', 1200]]) {
      for (const size of [max - 1, max]) {
        const value = 'x'.repeat(size);
        const parsed = validatePrioritySubmission(valid({ benchmarks, [field]: ` \t\r\n${value}\r\n ` }));
        assert.equal(parsed.ok, true, `${field}: ${size} characters should pass`);
        assert.equal(parsed.value[field], value);
      }
      assert.equal(validatePrioritySubmission(valid({ benchmarks, [field]: 'x'.repeat(max + 1) })).ok,
        false, `${field}: ${max + 1} characters should fail`);

      const prefix = 'x'.repeat(max - 2);
      for (const newline of ['\n', '\r\n', '\r']) {
        const parsed = validatePrioritySubmission(valid({ benchmarks, [field]: `${prefix}${newline}z` }));
        assert.equal(parsed.ok, true, `${field}: normalized text at the limit should pass`);
        assert.equal(parsed.value[field], `${prefix}\nz`);
        assert.equal(validatePrioritySubmission(valid({ benchmarks, [field]: `${prefix}${newline}zz` })).ok,
          false, `${field}: normalized text over the limit should fail`);
      }
    }

    for (const size of [0, 1, 2, 3]) {
      assert.equal(validatePrioritySubmission(valid({ benchmarks, accessInstructions: ` \t${'x'.repeat(size)}\r\n ` })).ok,
        false, `${size} instruction characters should fail`);
    }
    const minimum = validatePrioritySubmission(valid({ benchmarks, accessInstructions: ' \txxxx\r\n ', notes: ' \t\r\n ' }));
    assert.equal(minimum.ok, true);
    assert.equal(minimum.value.accessInstructions, 'xxxx');
    assert.equal(minimum.value.notes, '');
    assert.equal(validatePrioritySubmission(valid({ benchmarks, notes: undefined })).ok, true);
  });

  test(`multiline fields reject disallowed controls for ${selection}`, () => {
    const controls = [...Array.from({ length: 32 }, (_, code) => code), 127]
      .filter((code) => ![9, 10, 13].includes(code));
    for (const field of ['accessInstructions', 'notes']) {
      for (const code of controls) {
        assert.equal(validatePrioritySubmission(valid({ benchmarks, [field]: `Before${String.fromCharCode(code)}After` })).ok,
          false, `${field}: U+${code.toString(16).padStart(4, '0')} should fail`);
      }
    }
  });
}

test('model and code links accept 2048 characters and reject 2049', () => {
  for (const [field, prefix] of [
    ['modelLink', 'https://huggingface.co/example/model?revision=main&context='],
    ['codeLink', 'https://github.com/example/model?revision=main&context='],
  ]) {
    const link = prefix + 'x'.repeat(2048 - prefix.length);
    const parsed = validatePrioritySubmission(valid({ [field]: ` ${link} ` }));
    assert.equal(parsed.ok, true, `${field}: 2048 characters should pass`);
    assert.equal(parsed.value[field], link);
    assert.equal(validatePrioritySubmission(valid({ [field]: link + 'x' })).ok,
      false, `${field}: 2049 characters should fail`);
  }
});

test('checkout admits image-only orders and pauses text and mixed orders before any payment or intake work', async () => {
  assert.equal(typeof priorityEvaluation.startPriorityCheckout, 'function');
  const createdSessions = [];
  const savedSessions = [];
  const benchmarks = [['jevbench'], ['imagejevbench'], ['jevbench', 'imagejevbench']];
  let index = 0;

  for (const selectedBenchmarks of benchmarks) {
    for (const visibility of ['public', 'private']) {
      for (const pricingTier of ['api_or_small_open', 'large_open_gpu']) {
        index += 1;
        const submission = validatePrioritySubmission(valid({
          submissionId: randomUUID(),
          modelName: 'Imajev v4.2 / author/imajev-4b',
          modelLink: 'https://huggingface.co/author/imajev-4b',
          codeLink: 'https://github.com/author/imajev',
          accessInstructions: 'Public release weights.\nModel id: author/imajev-4b',
          notes: 'Review release 4.2.\nReference: https://example.com/release?view=public&version=4.2',
          benchmarks: selectedBenchmarks,
          visibility,
          pricingTier,
        })).value;
        const result = await priorityEvaluation.startPriorityCheckout({
          submission,
          stripeMode: 'test',
          stripeKey: 'sk_test_unit_only',
          origin: 'https://benchmarkheaven.com',
          requestId: 'request-' + index,
          findDuplicate: async () => {
            assert.deepEqual(selectedBenchmarks, ['imagejevbench']);
            return null;
          },
          checkIntake: async () => {
            assert.deepEqual(selectedBenchmarks, ['imagejevbench']);
            return { outcome: 'ok' };
          },
          prepareRequest: async (value, mode) => {
            assert.deepEqual(selectedBenchmarks, ['imagejevbench']);
            return { id: value.submissionId, checkoutUrl: null, mode };
          },
          createSession: async (input) => {
            createdSessions.push(input);
            return { id: 'cs_test_' + index, url: 'https://checkout.stripe.com/c/pay/cs_test_' + index };
          },
          saveSession: async (...args) => savedSessions.push(args),
          markFailed: async () => assert.fail('successful checkout must not be marked failed'),
          isConflict: () => false,
          logFailure: () => assert.fail('successful checkout must not be logged as a failure'),
        });

        if (selectedBenchmarks.includes('jevbench')) {
          assert.equal(result.status, 503);
          assert.equal(result.body.checkoutPaused, true);
          assert.equal(result.body.url, undefined);
          continue;
        }
        assert.equal(result.status, 200);
        assert.equal(result.body.url, 'https://checkout.stripe.com/c/pay/cs_test_' + index);
      }
    }
  }

  assert.equal(createdSessions.length, 4);
  assert.equal(savedSessions.length, 4);
  assert.deepEqual(createdSessions.map((session) => session.quote.totalAmount).sort((a, b) => a - b),
    [4900, 4900, 9900, 9900]);
});

test('checkout failures are visible with a request id and logged without request content', async () => {
  const failures = [];
  const markedFailed = [];
  const result = await priorityEvaluation.startPriorityCheckout({
    submission: validatePrioritySubmission(valid({ benchmarks: ['imagejevbench'], notes: 'private synthetic notes' })).value,
    stripeMode: 'live',
    stripeKey: 'sk_live_never_logged',
    origin: 'https://benchmarkheaven.com',
    requestId: 'request-7d1d',
    prepareRequest: async () => ({ id: 'row-7d1d', checkoutUrl: null }),
    createSession: async () => { throw new Error('Stripe response included private synthetic notes'); },
    saveSession: async () => assert.fail('failed session must not be saved'),
    markFailed: async (id) => markedFailed.push(id),
    isConflict: () => false,
    logFailure: (entry) => failures.push(entry),
  });

  assert.equal(result.status, 502);
  assert.equal(result.body.requestId, 'request-7d1d');
  assert.match(result.body.error, /Checkout could not be started/);
  assert.match(result.body.error, /request-7d1d/);
  assert.deepEqual(failures, [{ requestId: 'request-7d1d', phase: 'stripe', errorType: 'Error' }]);
  assert.deepEqual(markedFailed, ['row-7d1d']);
  assert.doesNotMatch(JSON.stringify(failures), /private synthetic notes|sk_live/);
});

test('priority request refuses pasted API keys and bad links', () => {
  assert.match(validatePrioritySubmission(valid({ notes: 'sk_live_123456789abcdefgh' })).error, /Do not enter API keys/);
  assert.match(validatePrioritySubmission(valid({ accessInstructions: 'Bearer ABCDEFGHIJKLMNOPQRSTUVWXYZ' })).error, /Do not enter API keys/);
  assert.equal(validatePrioritySubmission(valid({ modelLink: 'http://huggingface.co/example/jev' })).ok, false);
  assert.equal(validatePrioritySubmission(valid({ codeLink: 'https://evil.example/model' })).ok, false);
});

test('Stripe signatures require a valid HMAC and a fresh timestamp', () => {
  const body = Buffer.from('{"id":"evt_test","livemode":false}');
  const secret = 'whsec_test_secret_for_unit_test_only';
  const now = 1_800_000_000;
  const digest = createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${now}.`), body])).digest('hex');
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${digest}`, secret, now), true);
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${'0'.repeat(64)}`, secret, now), false);
  assert.equal(verifyStripeSignature(body, `t=${now - 301},v1=${digest}`, secret, now), false);
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${digest}`, 'wrong', now), false);
});

test('payment time comes only from a plausible signed event creation time', () => {
  const now = 1_790_000_000;
  assert.equal(paidAtFromStripeEvent(1_789_999_000, now), new Date(1_789_999_000 * 1000).toISOString());
  assert.equal(paidAtFromStripeEvent(now + 301, now), null);
  assert.equal(paidAtFromStripeEvent(1_600_000_000, now), null);
  assert.equal(paidAtFromStripeEvent('1789999000', now), null);
  assert.equal(paidAtFromStripeEvent(1_789_999_000.5, now), null);
  assert.equal(paidAtFromStripeEvent(undefined, now), null);
});

test('ranked text checkout requires a current offer and leaves mixed orders paused', async () => {
  const { textCheckoutOffer, isPriorityCheckoutPaused } = await import('../lib/submission-shared.mjs');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const offer = { id: 'a'.repeat(64), closesAt: '2026-12-01T13:00:00Z', comparisonDate: '2026-12-04' };
  const expected = { id: offer.id, comparisonDate: offer.comparisonDate, expiresAt: Date.parse(offer.closesAt) / 1000 };

  assert.deepEqual(textCheckoutOffer(offer, now), expected);
  assert.equal(textCheckoutOffer(offer, Date.parse('2026-12-01T12:25:00Z')), null);
  assert.equal(textCheckoutOffer(offer, Date.parse('2026-11-30T12:00:00Z')), null);
  assert.equal(textCheckoutOffer({ ...offer, comparisonDate: '2026-02-31' }, now), null);
  assert.equal(textCheckoutOffer({ ...offer, comparisonDate: '2026-12-01' }, now), null);
  assert.equal(textCheckoutOffer({ ...offer, id: 'stale' }, now), null);

  assert.equal(isPriorityCheckoutPaused(['jevbench']), true);
  assert.equal(isPriorityCheckoutPaused(['jevbench'], true), false);
  assert.equal(isPriorityCheckoutPaused(['jevbench', 'imagejevbench'], true), true);
  assert.equal(isPriorityCheckoutPaused(['imagejevbench']), false);
  assert.equal(isPriorityCheckoutPaused(['audiojevbench']), false);

  const submission = validatePrioritySubmission(valid({ rankedOfferId: offer.id })).value;
  assert.equal(submission.rankedOfferId, offer.id);
  assert.equal(validatePrioritySubmission(valid({ rankedOfferId: 'stale' })).value.rankedOfferId, undefined);
});

test('scores-only terms have no comparison date and require an affirmative buyer choice', async () => {
  const { textCheckoutOffer } = await import('../lib/submission-shared.mjs');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const offer = { id: 'c'.repeat(64), mode: 'scores_only', closesAt: '2026-12-01T13:00:00Z' };

  assert.deepEqual(textCheckoutOffer(offer, now), {
    id: offer.id, mode: 'scores_only', expiresAt: Date.parse(offer.closesAt) / 1000,
  });
  assert.equal(textCheckoutOffer({ ...offer, comparisonDate: '2026-12-04' }, now), null);
  assert.equal(textCheckoutOffer(offer, Date.parse(offer.closesAt)), null);
  assert.equal(validatePrioritySubmission(valid({ scoresOnly: true })).value.scoresOnly, true);
  assert.equal(validatePrioritySubmission(valid({ scoresOnly: 'true' })).value.scoresOnly, undefined);
});

// ---------- CR-920 / N180: state-driven paid text checkout gate ----------
const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const POOL = 'b'.repeat(64);
const eligibilityRow = (over = {}) => ({
  published_at: new Date(NOW - 1 * HOUR), status: 'eligible', eligible_complete_orders: 3,
  valid_until: new Date(NOW + 6 * HOUR), readback_sha256: POOL,
  offer: { id: 'a'.repeat(64), comparisonDate: '2026-12-14', closesAt: new Date(NOW + 2 * HOUR).toISOString() },
  ...over,
});
const gate = (row, pending = 0, now = NOW) => priorityEvaluation.evaluateTextEligibility(row, pending, now);

test('text eligibility opens only for a fresh, unexpired, eligible readback with headroom', () => {
  const open = gate(eligibilityRow(), 1);
  assert.equal(open.open, true);
  assert.equal(open.reason, 'eligible');
  assert.deepEqual(open.offer, {
    id: 'a'.repeat(64), comparisonDate: '2026-12-14', expiresAt: (NOW + 2 * HOUR) / 1000,
    capacityPoolId: POOL, maxSessions: 2,
  });
  assert.equal(gate(eligibilityRow({ eligible_complete_orders: 2 }), 0).offer.maxSessions, 2); // headroom 2
  assert.equal(gate(eligibilityRow({ eligible_complete_orders: 3 }), 2).offer.maxSessions, 1);
  // ISO strings (not only Date objects) work, and scores-only offers keep their mode
  const scores = gate(eligibilityRow({
    published_at: new Date(NOW - HOUR).toISOString(), valid_until: new Date(NOW + 2 * HOUR).toISOString(),
    offer: { id: 'c'.repeat(64), mode: 'scores_only', closesAt: new Date(NOW + 2 * HOUR).toISOString() },
  }));
  assert.equal(scores.open, true);
  assert.equal(scores.offer.mode, 'scores_only');
});

test('text eligibility refuses zero eligible, no headroom, stale, expired, no draw and malformed rows', () => {
  const refused = (row, pending, reason) => {
    const d = gate(row, pending);
    assert.deepEqual([d.open, d.reason, d.offer], [false, reason, undefined]);
  };
  refused(eligibilityRow({ eligible_complete_orders: 0 }), 0, 'zero_eligible');
  refused(eligibilityRow({ eligible_complete_orders: 2 }), 2, 'no_headroom'); // pending == eligible
  refused(eligibilityRow({ eligible_complete_orders: 2 }), 5, 'no_headroom');
  refused(eligibilityRow({ published_at: new Date(NOW - 12 * HOUR - 1000) }), 0, 'stale_readback'); // 12h + 1s
  assert.equal(gate(eligibilityRow({ published_at: new Date(NOW - 12 * HOUR) })).open, true); // exactly 12h still counts
  refused(eligibilityRow({ valid_until: new Date(NOW - 1) }), 0, 'expired_readback');
  refused(eligibilityRow({ valid_until: new Date(NOW) }), 0, 'expired_readback'); // now < valid_until is strict
  refused(eligibilityRow({ status: 'no_eligible_draw', offer: null, eligible_complete_orders: 0 }), 0, 'no_eligible_draw');
  refused(eligibilityRow({ status: 'no_eligible_draw' }), 0, 'no_eligible_draw'); // a stray offer cannot reopen it
  refused(eligibilityRow({ status: 'open' }), 0, 'invalid_status');
  refused(null, 0, 'no_row');
  refused(undefined, 0, 'no_row');
  refused(eligibilityRow({ published_at: new Date(NOW + HOUR) }), 0, 'invalid_published_at');
  refused(eligibilityRow({ published_at: 'not a date' }), 0, 'invalid_published_at');
  refused(eligibilityRow({ valid_until: null }), 0, 'invalid_valid_until');
  refused(eligibilityRow({ eligible_complete_orders: -1 }), 0, 'invalid_eligible_count');
  refused(eligibilityRow({ eligible_complete_orders: '3' }), 0, 'invalid_eligible_count');
  refused(eligibilityRow({ readback_sha256: 'short' }), 0, 'invalid_readback_hash');
  refused(eligibilityRow(), -1, 'invalid_pending_count');
  refused(eligibilityRow(), Number.NaN, 'invalid_pending_count');
  refused(eligibilityRow({ offer: null }), 0, 'invalid_offer');
  refused(eligibilityRow({ offer: { id: 'a'.repeat(64), comparisonDate: '2026-12-14', closesAt: new Date(NOW + 10 * 60_000).toISOString() } }), 0, 'invalid_offer'); // < 35 min
  refused(eligibilityRow({ valid_until: new Date(NOW + HOUR) }), 0, 'offer_outlives_readback'); // session would outlive the readback
  assert.equal(gate(eligibilityRow({ valid_until: new Date(NOW + 2 * HOUR) })).open, true); // closesAt == valid_until is fine
  refused(eligibilityRow({ offer: { id: 'x', comparisonDate: '2026-12-14', closesAt: new Date(NOW + 2 * HOUR).toISOString() } }), 0, 'invalid_offer');
});

test('the async loader reads the latest row, counts pending live and fails closed on every error', async () => {
  const load = (deps) => priorityEvaluation.resolveTextCheckoutOffer({ now: NOW, ...deps });
  const counted = [];
  const ok = await load({ readLatestRow: async () => eligibilityRow(), countPendingPaidText: async (row) => { counted.push(row.readback_sha256); return 1; } });
  assert.equal(ok.maxSessions, 2);
  assert.equal(ok.capacityPoolId, POOL);
  assert.deepEqual(counted, [POOL]); // the count is told which pool is "ours"

  const never = async () => assert.fail('must not count pending for a readback that is closed anyway');
  assert.equal(await load({ readLatestRow: async () => null, countPendingPaidText: never }), null);
  assert.equal(await load({ readLatestRow: async () => eligibilityRow({ status: 'no_eligible_draw' }), countPendingPaidText: never }), null);
  assert.equal(await load({ readLatestRow: async () => eligibilityRow({ published_at: new Date(NOW - 12 * HOUR - 1000) }), countPendingPaidText: never }), null);
  assert.equal(await load({ readLatestRow: async () => { throw new Error('db down'); }, countPendingPaidText: never }), null);
  assert.equal(await load({ readLatestRow: async () => eligibilityRow(), countPendingPaidText: async () => { throw new Error('count failed'); } }), null);
  assert.equal(await load({ readLatestRow: async () => eligibilityRow(), countPendingPaidText: async () => 3 }), null); // pending == eligible
  assert.equal(await load({ readLatestRow: async () => eligibilityRow(), countPendingPaidText: async () => 'many' }), null);
  assert.deepEqual(await priorityEvaluation.resolveTextCheckoutGate({ now: NOW, readLatestRow: async () => { throw new Error('x'); }, countPendingPaidText: never }),
    { open: false, reason: 'loader_error' });
});

// A live offer for the whole checkout: built from the same gate, closing ~2h after real time.
const liveOffer = () => priorityEvaluation.evaluateTextEligibility({
  ...eligibilityRow({
    published_at: new Date(Date.now() - HOUR), valid_until: new Date(Date.now() + 6 * HOUR),
    offer: { id: 'a'.repeat(64), comparisonDate: '2099-01-01', closesAt: new Date(Date.now() + 2 * HOUR).toISOString() },
  }),
}, 0).offer;

function checkoutRun(benchmarks, hooks = {}, overrides = {}) {
  const calls = { prepare: [], stripe: [], loader: 0 };
  const submission = validatePrioritySubmission(valid({ benchmarks, ...overrides })).value;
  const run = () => priorityEvaluation.startPriorityCheckout({
    submission, stripeMode: 'test', stripeKey: 'sk_test_unit_only', origin: 'https://benchmarkheaven.com', requestId: 'r',
    prepareRequest: async (s, mode, offer) => { calls.prepare.push(offer); return { id: 'row1', checkoutUrl: null }; },
    createSession: async (input) => { calls.stripe.push(input); return { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }; },
    saveSession: async () => {}, markFailed: async () => {}, beginDispatch: async () => true, abandonBeforeDispatch: async () => true,
    isConflict: () => false, logFailure: () => {},
    ...hooks,
  });
  return { calls, run, submission };
}

test('paid text checkout opens only through the loader and passes the capacity claim to the order', async () => {
  const offer = liveOffer();
  let loads = 0;
  const loadTextOffer = async () => { loads++; return offer; };
  const text = checkoutRun(['jevbench'], { loadTextOffer }, { rankedOfferId: offer.id });
  const result = await text.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.url, 'https://checkout.stripe.com/c/pay/cs_1');
  assert.equal(text.calls.prepare[0].capacityPoolId, POOL);
  assert.equal(text.calls.prepare[0].maxSessions, 3);
  assert.equal(text.calls.stripe[0].offer.expiresAt, offer.expiresAt);
  assert.equal(loads, 3); // admit, again before the order is prepared, and again once it is prepared (before Stripe)

  const mixed = checkoutRun(['jevbench', 'imagejevbench'], { loadTextOffer }, { rankedOfferId: offer.id });
  const blocked = await mixed.run();
  assert.equal(blocked.status, 503);
  assert.equal(blocked.body.checkoutPaused, true);
  assert.match(blocked.body.error, /Place separate Fast Lane orders for JevBench and ImageJevBench/);
  assert.deepEqual([mixed.calls.prepare.length, mixed.calls.stripe.length], [0, 0]);

  // wrong offer id, private visibility or an API endpoint never match the offer
  for (const over of [{ rankedOfferId: 'f'.repeat(64) }, { rankedOfferId: offer.id, visibility: 'private' }, { rankedOfferId: offer.id, accessType: 'api_endpoint', apiUrl: 'https://api.example.com/v1' }, {}]) {
    const refused = checkoutRun(['jevbench'], { loadTextOffer }, over);
    const r = await refused.run();
    assert.equal(r.status, 503, JSON.stringify(over));
    assert.deepEqual([refused.calls.prepare.length, refused.calls.stripe.length], [0, 0]);
  }
});

test('CR-931: API-served JevBench orders open paid text only under a scores-only offer with apiEndpoints true', async () => {
  const { textCheckoutOffer } = await import('../lib/submission-shared.mjs');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const base = { id: 'c'.repeat(64), mode: 'scores_only', closesAt: '2026-12-01T13:00:00Z' };
  assert.equal(textCheckoutOffer({ ...base, apiEndpoints: true }, now).apiEndpoints, true);
  for (const flag of [undefined, false, 'true', 1]) {
    assert.equal(Object.hasOwn(textCheckoutOffer({ ...base, apiEndpoints: flag }, now), 'apiEndpoints'), false, String(flag));
  }
  // a ranked (comparison-date) offer never carries the API flag
  const ranked = { id: 'd'.repeat(64), comparisonDate: '2026-12-05', closesAt: '2026-12-01T13:00:00Z', apiEndpoints: true };
  assert.equal(Object.hasOwn(textCheckoutOffer(ranked, now) ?? {}, 'apiEndpoints'), false);

  const scoresOnlyOffer = (apiEndpoints) => priorityEvaluation.evaluateTextEligibility({
    ...eligibilityRow({
      published_at: new Date(Date.now() - HOUR), valid_until: new Date(Date.now() + 6 * HOUR),
      offer: { id: 'e'.repeat(64), mode: 'scores_only', closesAt: new Date(Date.now() + 2 * HOUR).toISOString(),
        ...(apiEndpoints === undefined ? {} : { apiEndpoints }) },
    }),
  }, 0).offer;
  const api = { accessType: 'api_endpoint', apiUrl: 'https://api.example.com/v1', scoresOnly: true };
  const open = scoresOnlyOffer(true);
  assert.equal(priorityEvaluation.currentTextCheckoutOffer(open).apiEndpoints, true);

  const accepted = checkoutRun(['jevbench'], { loadTextOffer: async () => open }, { ...api, rankedOfferId: open.id });
  const ok = await accepted.run();
  assert.equal(ok.status, 200);
  assert.equal(accepted.calls.prepare[0].apiEndpoints, true);
  assert.equal(accepted.calls.stripe[0].offer.mode, 'scores_only');
  // open weights still qualify under the same offer
  const weights = checkoutRun(['jevbench'], { loadTextOffer: async () => open }, { rankedOfferId: open.id, scoresOnly: true });
  assert.equal((await weights.run()).status, 200);

  for (const [label, offer, over] of [
    ['default offer (flag absent)', scoresOnlyOffer(undefined), api],
    ['flag false', scoresOnlyOffer(false), api],
    ['private visibility', open, { ...api, visibility: 'private' }],
    ['api_endpoint without a URL', open, { ...api, apiUrl: '' }],
    ['not scores-only', open, { ...api, scoresOnly: undefined }],
  ]) {
    const refused = checkoutRun(['jevbench'], { loadTextOffer: async () => offer }, { ...over, rankedOfferId: offer.id });
    const r = await refused.run();
    assert.equal(r.status, 503, label);
    assert.deepEqual([refused.calls.prepare.length, refused.calls.stripe.length], [0, 0], label);
  }
});

test('paid text checkout refuses in every closed gate state and when the loader throws', async () => {
  const closed = {
    'no loader at all': undefined,
    'null offer (no row, stale, expired, no draw, no headroom)': async () => null,
    'loader throws': async () => { throw new Error('accounts database down'); },
    'loader returns junk': async () => ({ id: 'a'.repeat(64), maxSessions: 2 }),
    'loader returns an offer without capacity': async () => { const { capacityPoolId, ...rest } = liveOffer(); return rest; },
    'loader returns zero headroom': async () => ({ ...liveOffer(), maxSessions: 0 }),
    'loader returns an offer that closes in 10 minutes': async () => ({ ...liveOffer(), expiresAt: Math.floor(Date.now() / 1000) + 600 }),
  };
  for (const [name, loadTextOffer] of Object.entries(closed)) {
    for (const benchmarks of [['jevbench'], ['jevbench', 'imagejevbench']]) {
      const { calls, run } = checkoutRun(benchmarks, { loadTextOffer, findDuplicate: async () => null, checkIntake: async () => ({ outcome: 'ok' }) }, { rankedOfferId: 'a'.repeat(64) });
      const result = await run();
      assert.equal(result.status, 503, name);
      assert.equal(result.body.checkoutPaused, true, name);
      assert.deepEqual([calls.prepare.length, calls.stripe.length], [0, 0], name);
    }
  }
});

test('the offer is re-checked before the order and again before Stripe: closing or switching pool refuses and abandons the claim', async () => {
  const first = liveOffer();
  const changed = [null, { ...first, capacityPoolId: 'c'.repeat(64) }, { ...first, id: 'd'.repeat(64) }];
  for (const second of changed) {
    // gate changes after the first read but before the order is prepared: nothing is stored
    const early = [first, second];
    const a = checkoutRun(['jevbench'], { loadTextOffer: async () => early.shift() ?? null }, { rankedOfferId: first.id });
    assert.equal((await a.run()).status, 503);
    assert.deepEqual([a.calls.prepare.length, a.calls.stripe.length], [0, 0]);

    // gate changes while the order is being prepared: the claim is abandoned and Stripe is never called
    const late = [first, first, second];
    const abandoned = [];
    const b = checkoutRun(['jevbench'], {
      loadTextOffer: async () => late.shift() ?? null,
      abandonBeforeDispatch: async (id) => { abandoned.push(id); return true; },
    }, { rankedOfferId: first.id });
    assert.equal((await b.run()).status, 503);
    assert.equal(b.calls.prepare.length, 1);
    assert.equal(b.calls.stripe.length, 0);
    assert.deepEqual(abandoned, ['row1']);
  }
  // a changed headroom on the same readback keeps the order open (maxSessions is live state)
  const answers = [first, first, { ...first, maxSessions: 1 }];
  const { calls, run } = checkoutRun(['jevbench'], { loadTextOffer: async () => answers.shift() }, { rankedOfferId: first.id });
  assert.equal((await run()).status, 200);
  assert.equal(calls.stripe.length, 1);
});

test('image-only and free intake never depend on the text gate, whatever state it is in', async () => {
  for (const loadTextOffer of [undefined, async () => null, async () => { throw new Error('boom'); }, async () => assert.fail('image-only must not read the text gate')]) {
    const { calls, run } = checkoutRun(['imagejevbench'], { loadTextOffer });
    const result = await run();
    assert.equal(result.status, 200);
    assert.equal(result.body.url, 'https://checkout.stripe.com/c/pay/cs_1');
    assert.deepEqual([calls.prepare.length, calls.stripe.length], [1, 1]);
    assert.equal(calls.prepare[0], undefined); // no capacity claim for image orders
  }
  // the public form helper and the safe loader never throw either
  assert.equal(await priorityEvaluation.loadTextCheckoutOfferSafely(async () => { throw new Error('x'); }), null);
  assert.equal(await priorityEvaluation.loadTextCheckoutOfferSafely(undefined), null);
  assert.equal(priorityEvaluation.currentTextCheckoutOffer(null), null);
  assert.equal(priorityEvaluation.currentTextCheckoutOffer({ bogus: true }), null);
  const publicOffer = priorityEvaluation.currentTextCheckoutOffer(liveOffer());
  assert.equal('capacityPoolId' in publicOffer || 'maxSessions' in publicOffer, false);
});

test('the legacy pay link cannot open paid text: it carries no ranked offer, so an open gate still leaves it paused', async () => {
  const open = liveOffer();
  // exactly what app/api/priority-evaluation/pay/[id] builds from a stored row (no accessType, visibility or rankedOfferId)
  const row = { email: 'a@example.com', modelName: 'M', benchmarks: ['jevbench'], visibility: 'public', quote: { currency: 'usd', unitAmount: 4900, quantity: 1, totalAmount: 4900 } };
  const result = await priorityEvaluation.startPriorityCheckout({
    submission: row, stripeMode: 'test', stripeKey: 'sk_test_unit_only', origin: 'https://benchmarkheaven.com', requestId: 'r',
    loadTextOffer: async () => open,
    prepareRequest: async () => assert.fail('legacy text link must not prepare an order'),
    createSession: async () => assert.fail('legacy text link must not reach Stripe'),
    saveSession: async () => {}, markFailed: async () => {}, isConflict: () => false, logFailure: () => {},
  });
  assert.equal(result.status, 503);
  const imageRow = { ...row, benchmarks: ['imagejevbench'] };
  const image = await priorityEvaluation.startPriorityCheckout({
    submission: imageRow, stripeMode: 'test', stripeKey: 'sk_test_unit_only', origin: 'https://benchmarkheaven.com', requestId: 'r',
    prepareRequest: async () => ({ id: 'row1', checkoutUrl: null }),
    createSession: async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }),
    saveSession: async () => {}, markFailed: async () => {}, isConflict: () => false, logFailure: () => {},
  });
  assert.equal(image.status, 200);
  const pay = fs.readFileSync(new URL('../app/api/priority-evaluation/pay/[id]/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(pay, /loadTextOffer:|loadTextCheckoutOffer/);
});

test('every checkout entry point reads the same database-backed gate and the constant is gone', () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('lib/priority-evaluation.mjs'), /TEXT_CHECKOUT_OFFER\b/);
  for (const p of ['app/api/submissions/route.ts', 'app/api/priority-evaluation/checkout/route.ts']) {
    assert.match(read(p), /loadTextOffer: loadTextCheckoutOffer/, p);
  }
  const submissions = read('app/api/submissions/route.ts');
  assert.match(submissions, /v\.fastLane && v\.benchmarks\.includes\('jevbench'\) \? await loadTextCheckoutOffer\(\) : null/);
  assert.match(read('app/submit/page.tsx'), /currentTextCheckoutOffer\(await loadTextCheckoutOffer\(\)\)/);

  const dbSrc = read('lib/priority-evaluation-db.ts');
  // The gate SQL lives in lib/text-capacity.mjs (shared with the locked reservation); the loader must use those constants.
  assert.match(dbSrc, /import \{[^}]*LATEST_TEXT_ELIGIBILITY[^}]*PENDING_PAID_TEXT[^}]*\} from '\.\/text-capacity\.mjs'/);
  assert.match(dbSrc, /p\.query\(LATEST_TEXT_ELIGIBILITY\)/);
  assert.match(dbSrc, /p\.query\(PENDING_PAID_TEXT, \[mode, row\.readback_sha256\]\)/);
  const db = read('lib/text-capacity.mjs') + dbSrc;
  assert.match(db, /ORDER BY published_at DESC, id DESC LIMIT 1/);
  assert.match(db, /'jevbench' = ANY\(benchmarks\)/);
  assert.match(db, /paid_at IS NOT NULL/);
  assert.match(db, /result_delivered_at IS NULL/);
  assert.match(db, /status IN \('paid','review_passed','refund_due','refund_pending'\)/);
  assert.match(db, /paid_at IS NULL AND ranked_checkout_offer IS NOT NULL AND checkout_expired_at IS NULL\s+AND status IN \('checkout_pending','checkout_failed'\) AND created_at > now\(\) - interval '24 hours'/);
  assert.match(db, /stripe_mode=\$1/);
  assert.match(db, /capacityPoolId','']\)? ?<> \$2|COALESCE\(ranked_checkout_offer->>'capacityPoolId',''\) <> \$2/);
  assert.match(db, /\}\)\(\)\.catch\(\(err\) => \{[\s\S]*?console\.warn\('\[text-gate\] closed: loader error'[\s\S]*?return null;\s*\}\)/); // every loader error is a logged, closed gate
  assert.match(db, /export async function loadTextCheckoutOffer/);
});

test('migration 004 equals the runtime copy, runs only on the text gate path and is append-only', async () => {
  const { TEXT_ELIGIBILITY_SCHEMA_SQL } = await import('../lib/accounts-schema.mjs');
  const sql = fs.readFileSync(new URL('../db/accounts/004_text_eligibility.sql', import.meta.url), 'utf8');
  assert.equal(TEXT_ELIGIBILITY_SCHEMA_SQL, sql);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS fastlane_text_eligibility/);
  for (const col of ['published_at timestamptz NOT NULL', 'source_entry text NOT NULL', 'route_id text NOT NULL',
    "status text NOT NULL CHECK (status IN ('eligible', 'no_eligible_draw'))",
    'eligible_complete_orders integer NOT NULL CHECK (eligible_complete_orders >= 0)', 'valid_until timestamptz NOT NULL',
    'readback_sha256 char(64) NOT NULL', 'offer jsonb CHECK']) assert.ok(sql.includes(col), col);
  assert.match(sql, /BEFORE UPDATE OR DELETE OR TRUNCATE ON fastlane_text_eligibility/);
  assert.doesNotMatch(sql, /DROP TRIGGER/); // re-apply must not take an exclusive lock on the table
  assert.match(sql, /CREATE INDEX IF NOT EXISTS fastlane_text_eligibility_published_idx/);
  assert.match(sql, /pg_try_advisory_xact_lock\(hashtext\('bh_accounts_priority_eval_schema'\)\)/);
  const dbSrc = fs.readFileSync(new URL('../lib/priority-evaluation-db.ts', import.meta.url), 'utf8');
  const readyChain = dbSrc.match(/ready \?\?= ([\s\S]*?);\n/);
  assert.ok(readyChain, 'accountsDb() ready chain not found');
  // A failing text-gate DDL must never break the shared pool used by image-only and free intake.
  assert.doesNotMatch(readyChain[1], /TEXT_ELIGIBILITY_SCHEMA_SQL/);
  const loader = dbSrc.slice(dbSrc.indexOf('export async function loadTextCheckoutOffer'));
  assert.match(loader, /textGateReady \?\?= p\.query\(TEXT_ELIGIBILITY_SCHEMA_SQL\)/);
  assert.ok(loader.indexOf('await accountsDb()') < loader.indexOf('TEXT_ELIGIBILITY_SCHEMA_SQL'));
});
