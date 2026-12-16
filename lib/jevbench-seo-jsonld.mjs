const SITE = 'https://benchmarkheaven.com';
export const escapeJsonLd = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const introduction = { question: 'What is JevBench?', answer: 'JevBench is Benchmark Heaven’s benchmark for AI decision models, including Jev-compatible systems: state and a bounded rubric in, a typed answer out. It measures Intelligence, Calibration, Speed and Cost.' };
const timeLimit = { question: 'Why does JevBench have a 10-second limit per decision?', answer: 'A decision model runs inside live software, where an answer that arrives half a minute late is usually as useless as no answer. A median time hides this: a system can answer most items in a fraction of a second and still spend 30 seconds or more on many of them. From v1.7.0 the limit makes the slow tail count, in Intelligence (a late decision counts as failed) and in Speed (all times count).' };

export function jevbenchFaq(data) {
  // Review 6 Oct 2026: /jev-models ranks open weights only; API offerings are ranked on /jev-models/api.
  const first = data.openRanked[0];
  const open = data.openWeightAlternatives.find((r) => r.capability_eligible && r.open_board_rank != null);
  const score = (n) => Number.isFinite(n) ? n.toFixed(1) : 'not published';
  return [
    introduction,
    { question: 'Which model ranks #1 on JevBench?', answer: `${first.display} ranks #1 on the open-weights board by Capability Score (${score(first.capability)}) among ${data.openRanked.length} ranked open-weights models in ${data.artifact.revision}. API offerings are ranked separately on the API leaderboard (${SITE}/jev-models/api). Composite is secondary.` },
    { question: 'What is the best open-weight Jev alternative?', answer: open ? `${open.display} is the highest eligible open-weight Jev-compatible alternative in ${data.artifact.revision}, with Capability ${score(open.capability)} and rank #${open.open_board_rank} on the open-weights board. Review its licence and source before deployment.` : `No eligible open-weight Jev-compatible alternative has published openness evidence in ${data.artifact.revision}.` },
    { question: 'How is the Capability Score computed?', answer: `Capability is the arithmetic mean of Intelligence and Calibration. Official ranks include only ranked models within the cost cap (${data.feed.capability_policy.cost_cap_usd_per_1000} USD per 1,000 decisions) and median-latency cap (${data.feed.capability_policy.median_latency_cap_s} seconds). The reference is Jev 1.13.0. Composite is secondary.` },
    timeLimit,
  ];
}
export function jevbenchUnifiedFaq(artifact) {
  const leader = artifact.systems.find(row => row.key === artifact.board.capability.order[0]);
  return [
    introduction,
    ...(leader ? [{ question: 'How close are the highest JevBench Capability scores?', answer: artifact.board.capability.leader_wording ?? `${leader.display} leads the ${artifact.revision} leaderboard by Capability (${leader.capability.toFixed(1)}).${leader.epoch_conversion ? ' Its Epoch 2 measurement was converted to the Epoch 1 scale.' : ''}` }] : []),
    { question: 'How is the Capability Score computed?', answer: 'Capability averages Intelligence and Calibration. The official Capability ranking includes models within the frozen dollar-cost and median-latency caps. Open-weight models and hosted APIs appear together.' },
    { question: 'What does ≈E2 mean?', answer: 'The result was measured only on Pool Epoch 2 and converted to the Epoch 1 scale using reference models measured on both pools.' },
    timeLimit,
  ];
}

export function jevbenchMainJsonLd(data, { faq = jevbenchFaq(data), downloadPath = '/api/jevbench/latest' } = {}) {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Dataset', name: 'JevBench', description: faq[0].answer, url: `${SITE}/jev-models`,
      dateModified: data.date, version: data.artifact.revision,
      creator: { '@type': 'Organization', name: 'Benchmark Heaven', url: SITE },
      license: 'https://github.com/fstandhartinger/jevbench/blob/main/LICENSE',
      distribution: { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}${downloadPath}` } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Benchmark Heaven', item: SITE },
      { '@type': 'ListItem', position: 2, name: 'JevBench', item: `${SITE}/jev-models` },
    ] },
    { '@type': 'FAQPage', mainEntity: faq.map(({question,answer}) => ({ '@type': 'Question', name: question, acceptedAnswer: {'@type': 'Answer', text: answer} })) },
  ] };
}
