// CR-66.3: qualified free router workers before the paid OpenRouter pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FREE_ROUTER_WORKERS, freeRouterCandidates, selectModel, selectModelForWorker } from '../ops/rebuild-2026-09/bin/worker-policy.mjs';
import { selectProducerCritic } from '../ops/daily/policy.mjs';

const eci = (id, org, score) => ({ id, org, family_key: id.split('::')[0], benchmarks: { epoch_eci: score } });
const dataset = { models: [eci('kimi-k3::max', 'Moonshot AI', 158.55), eci('kimi-k3::low', 'Moonshot AI'),
  eci('qwen3.8-27b::xhigh', 'Qwen', 152.69), eci('union-alpha::default', 'Stealth'), eci('glm-5.3-flash::default', 'Z.ai', 153.76)] };
const catalog = [{ id: 'z-ai/glm-5.3-flash', pricing: { prompt: '0.00000009', completion: '0.0000003' } }];
const healthy = { models: { 'kimi-k3': { usable: true, rank: 0 }, 'qwen3.8-27b': { usable: true, rank: 1 } }, union_alpha: { available: true, ranked_api: [{ key: 'ua-openrouter', health: 'healthy' }] } };

test('CR-66.3: a free router worker qualifies by its exact family ECI, and only while healthy', () => {
  const free = freeRouterCandidates(dataset, healthy);
  // The ECI is family-level. The runner still sends the configured max effort.
  assert.deepEqual(free.map((c) => [c.id, c.epoch_eci, c.reasoning_effort, c.input_per_1m + c.output_per_1m]), [['chutes/moonshotai/Kimi-K3-TEE', 158.55, 'max', 0]]);
  // Qwen3.8 27B (152.69 < 152.78) and Union Alpha (no Epoch ECI) stay out although healthy.
  assert.equal(FREE_ROUTER_WORKERS.length, 3);
  assert.deepEqual(freeRouterCandidates(dataset, { ...healthy, models: { 'kimi-k3': { usable: false, rank: 0 } } }), []);
  assert.deepEqual(freeRouterCandidates(dataset, null), []);
});

test('CR-66.3 + CR-73.4: the free route is spent on the critic; the producer stays paid while one is viable; unhealthy free → paid pair', () => {
  const freeRouter = freeRouterCandidates(dataset, healthy);
  // CR-73.4 (supersedes CR-66.3's producer-first order): the one qualifying free route saves ~4.6 min on a critic
  // call and ~0.1 min on a producer call, and the different-family rule lets it serve only one role per packet.
  const producer = selectModel(catalog, dataset, { scheduled: true, freeRouter });
  assert.equal(producer.id, 'z-ai/glm-5.3-flash');
  const freeCriticNow = selectModel(catalog, dataset, { scheduled: true, freeRouter, critic: true, producers: ['z-ai/glm-5.3-flash'] });
  assert.equal(freeCriticNow.id, 'chutes/moonshotai/Kimi-K3-TEE');
  assert.equal(freeCriticNow.transport, 'router');
  assert.equal(freeCriticNow.input_per_1m + freeCriticNow.output_per_1m, 0);
  // `any` restores the CR-66.3 order for a run that asks for it.
  assert.equal(selectModel(catalog, dataset, { scheduled: true, freeRouter, freeRouteRole: 'any' }).id, 'chutes/moonshotai/Kimi-K3-TEE');
  assert.throws(() => selectModel(catalog, dataset, { scheduled: true, freeRouter, freeRouteRole: 'cheapest' }), /Unsupported free-route role/);
  // The route is only ordered last for a producer, never removed: with no viable paid candidate it is still taken.
  assert.equal(selectModel(catalog, dataset, { scheduled: true, freeRouter, maxPricePer1M: 0.0001 }).id, 'chutes/moonshotai/Kimi-K3-TEE');
  const critic = selectModel(catalog, dataset, { scheduled: true, freeRouter, critic: true, producers: ['moonshotai/Kimi-K3-TEE'] });
  assert.equal(critic.id, 'z-ai/glm-5.3-flash');
  // With a second qualified free worker of another family, both roles are free.
  const workers = [...FREE_ROUTER_WORKERS, { id: 'chutes/zai-org/GLM-Free', router_model: 'fw-glm', provider_model: 'zai-org/GLM-Free', health: ['models', 'glm-free'], variant_model_id: 'glm-5.3-flash::default', reasoning_effort: null, allowed_as: 'z-ai/glm-5.3-flash' }];
  const both = freeRouterCandidates(dataset, { ...healthy, models: { ...healthy.models, 'glm-free': { usable: true, rank: 2 } } }, { workers });
  const freeCritic = selectModel(catalog, dataset, { scheduled: true, freeRouter: both, critic: true, producers: ['moonshotai/Kimi-K3-TEE'] });
  assert.equal(freeCritic.id, 'chutes/zai-org/GLM-Free');
  assert.equal(freeCritic.input_per_1m + freeCritic.output_per_1m, 0);
  // A recorded failure excludes the free route for the rest of the run; the paid model takes over.
  assert.equal(selectModelForWorker(catalog, dataset, { scheduled: true, freeRouter, excludeModels: ['chutes/moonshotai/Kimi-K3-TEE'] }).id, 'z-ai/glm-5.3-flash');
  // Unhealthy free workers: the paid pool as before. Unscheduled or pinned calls never get a router worker.
  assert.equal(selectModel(catalog, dataset, { scheduled: true, freeRouter: freeRouterCandidates(dataset, {}) }).id, 'z-ai/glm-5.3-flash');
  assert.throws(() => selectModel(catalog, dataset, { scheduled: false, freeRouter }), /No supported viable/);
});

test('CR-66.3 + CR-73.4: the daily run report pairs a paid producer with the free different-family critic', () => {
  const free_router = freeRouterCandidates(dataset, healthy);
  const paid = [{ id: 'deepseek/deepseek-v4-flash-0731', family: 'deepseek', epoch_eci: 154.45, input_per_1m: 0.06, output_per_1m: 0.12 }];
  const pair = selectProducerCritic({ free_router, free_verified: [], cheap_verified: paid });
  // The report must name the pair the selector takes (CR-73.4), not the one CR-66.3 took.
  assert.deepEqual([pair.producer.id, pair.critic.id], ['deepseek/deepseek-v4-flash-0731', 'chutes/moonshotai/Kimi-K3-TEE']);
  assert.deepEqual(Object.entries(selectProducerCritic({ free_router, free_verified: [], cheap_verified: paid }, { freeRouteRole: 'any' })).map(([, m]) => m.id),
    ['chutes/moonshotai/Kimi-K3-TEE', 'deepseek/deepseek-v4-flash-0731']);
  // Only the free route is viable at all: it produces, and there is no different-family critic — fail closed.
  assert.throws(() => selectProducerCritic({ free_router, free_verified: [], cheap_verified: [] }), /no different-family critic/);
  assert.equal(selectProducerCritic({ free_router: [], free_verified: [], cheap_verified: [...paid, { id: 'z-ai/glm-5.3-flash', family: 'z-ai', epoch_eci: 153.76, input_per_1m: 0.09, output_per_1m: 0.3 }] }).producer.id, 'deepseek/deepseek-v4-flash-0731');
});

test('CR-67.3: the critic fallback re-offers excluded paid models but never a free route that already failed in this run', () => {
  const freeRouter = freeRouterCandidates(dataset, healthy);
  const deepseek = { id: 'deepseek/deepseek-v4-flash-0731', pricing: { prompt: '0.00000006', completion: '0.00000012' } };
  const data = { models: [...dataset.models, eci('deepseek-v4-flash-0731::default', 'DeepSeek', 154.45)] };
  // Producer GLM (z-ai); Kimi (free) and DeepSeek (paid) both failed earlier in the run → DeepSeek is retried, not Kimi.
  const critic = selectModelForWorker([...catalog, deepseek], data, { scheduled: true, critic: true, freeRouter, producers: ['z-ai/glm-5.3-flash'],
    excludeModels: ['chutes/moonshotai/Kimi-K3-TEE', deepseek.id] });
  assert.equal(critic.id, deepseek.id);
  // Only the failed free route left as a critic candidate: fail closed instead of another slow retry.
  assert.throws(() => selectModelForWorker(catalog, dataset, { scheduled: true, critic: true, freeRouter, producers: ['z-ai/glm-5.3-flash'],
    excludeModels: ['chutes/moonshotai/Kimi-K3-TEE'] }), /No supported viable/);
});
