// CR-922: v2.1 joins only through the builder's exact product/configuration attachment.
// A mixed-model harness is retained as a registry observation without a catalog identity.
export const singleCodingAgentProduct = (name) => typeof name === 'string'
  && name.trim().length > 0 && !/\s(?:\+|&|and)\s/i.test(name);

export function codingAgentV21ModelIds(models) {
  const labels = new Map();
  for (const model of models) for (const result of model.coding_agent_results_v2_1 || []) {
    const name = result.source_model_name;
    if (!singleCodingAgentProduct(name)) continue;
    // An explicitly configured label can never resolve to the unspecified default.
    if (model.variant === 'default' && /\([^)]*\b(?:minimal|low|medium|high|xhigh|max|none)\b/i.test(name)) continue;
    if (!labels.has(name)) labels.set(name, new Set());
    labels.get(name).add(model.id);
  }
  return new Map([...labels].filter(([, ids]) => ids.size === 1).map(([name, ids]) => [name, [...ids][0]]));
}

export function joinCodingAgentV21Observations(snapshot, models) {
  const ids = codingAgentV21ModelIds(models);
  const byId = new Map(models.map(model => [model.id, model]));
  return { ...snapshot, observations: snapshot.observations.map(observation => {
    if (observation.benchmark_id !== 'aa-coding-agent-index::2.1') return observation;
    const model = byId.get(ids.get(observation.subject.name));
    return { ...observation, subject: { ...observation.subject, model_id: model?.id ?? null, variant: model?.variant ?? null } };
  }) };
}
