// Stable, dated observations for score boards that are stored on model rows
// rather than in the versioned benchmark registry.  These are deliberately
// history-only axes: adding them to the registry would change the denominator
// of the product's benchmark coverage count.

export const HEADLINE_REGISTRY = Object.freeze([
  // CR-634: `::snapshot` is the v4.x board (frozen 2026-10-27 in artificialanalysis-v4.json, kept so its history never
  // reads as withdrawn). v5.0 is its own family: the generic median-ratio history bridge never maps v4 values onto v5;
  // the only v4→v5 values are the labelled isotonic estimates on the model rows (lib/aa-index-surrogate.mjs).
  { id: 'aa-intelligence-index::snapshot', family: 'aa-intelligence-index', version: 'snapshot', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Artificial Analysis Intelligence Index v4.x (frozen)' } },
  { id: 'aa-intelligence-index-v5::5.0', family: 'aa-intelligence-index-v5', version: '5.0', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Artificial Analysis Intelligence Index v5.0', bridge_break: true } },
  { id: 'aa-coding-index::snapshot', family: 'aa-coding-index', version: 'snapshot', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Artificial Analysis Coding Index' } },
  { id: 'aa-agentic-index::snapshot', family: 'aa-agentic-index', version: 'snapshot', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Artificial Analysis Agentic Index' } },
  { id: 'epoch-eci::general', family: 'epoch-eci', version: 'general', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Epoch general ECI' } },
  { id: 'epoch-eci::software', family: 'epoch-eci', version: 'software', status: 'active', version_status: 'published', scoring: { unit: 'points', higher_better: true, metric: 'Epoch Software Engineering ECI' } },
  { id: 'designarena-frontend::snapshot', family: 'designarena-frontend', version: 'snapshot', status: 'active', version_status: 'published', scoring: { unit: 'Elo', higher_better: true, metric: 'DesignArena Web Apps (agentic) Elo' } },
  { id: 'designarena-fullstack::snapshot', family: 'designarena-fullstack', version: 'snapshot', status: 'active', version_status: 'published', scoring: { unit: 'Elo', higher_better: true, metric: 'DesignArena Full-Stack Elo' } },
]);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

function sourceRef({ url, retrievedAt, file, sha256, locator }) {
  return {
    url: url || null,
    retrieved_at: retrievedAt || null,
    published_at: null,
    sha256: sha256 || null,
    file: file || null,
    locator: locator || null,
  };
}

function observation({ id, benchmarkId, sourceId, name, catalogModelId, value, unit, source, protocol }) {
  if (!finite(value)) return null;
  return {
    id,
    benchmark_id: benchmarkId,
    subject: {
      // source_id is the immutable upstream identity; model_id is intentionally
      // the same identity so history can bridge even when our catalog join is
      // later renamed. The optional catalog_model_id is only a display join.
      source_id: sourceId,
      model_id: sourceId,
      catalog_model_id: catalogModelId || null,
      name,
      variant: null,
      harness: null,
    },
    value,
    unit,
    basis: 'measured',
    source,
    protocol,
    comparison_key: null,
  };
}

function uniqueCatalogId(rows, predicate) {
  const matches = (rows || []).filter(predicate).map((row) => row.id);
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Convert the current AA, Epoch and DesignArena source snapshots to history
 * observations.  `modelRows` is only used for an audited display join; an
 * ambiguous join is left null and never guessed.
 */
export function buildHeadlineObservations({ artificialanalysis = null, artificialanalysisV4 = null, designarena = null, epochEci = null, modelRows = [], files = {}, agentic = null } = {}) {
  const rows = [];
  // CR-634: a v5 snapshot (index_version 5.x) feeds the v5 board; the v4.x boards (Intelligence, Coding) come from the
  // frozen v4 snapshot. A legacy snapshot without index_version is the v4.x file itself.
  const isV5 = String(artificialanalysis?.index_version ?? '4').split('.')[0] === '5';
  const boards = [];
  if (artificialanalysis) boards.push({ snapshot: artificialanalysis, file: files.artificialanalysis || 'data/raw/artificialanalysis.json',
    fields: isV5 ? [['artificial_analysis_intelligence_index', 'aa-intelligence-index-v5::5.0', 'AA Intelligence Index v5.0']]
      : [['artificial_analysis_intelligence_index', 'aa-intelligence-index::snapshot', 'AA Intelligence Index'], ['artificial_analysis_coding_index', 'aa-coding-index::snapshot', 'AA Coding Index']] });
  if (isV5 && artificialanalysisV4) boards.push({ snapshot: artificialanalysisV4, file: files.artificialanalysisV4 || 'data/raw/artificialanalysis-v4.json',
    fields: [['artificial_analysis_intelligence_index', 'aa-intelligence-index::snapshot', 'AA Intelligence Index v4.x (frozen)'], ['artificial_analysis_coding_index', 'aa-coding-index::snapshot', 'AA Coding Index v4.x (frozen)']] });
  for (const { snapshot, file, fields } of boards) {
    const aaSource = sourceRef({ url: snapshot.endpoint || snapshot.source_url, retrievedAt: snapshot.collected_at, file, sha256: snapshot.sha256 });
    for (const model of snapshot.models || []) {
      const evaluations = model.evaluations || {};
      const catalogId = uniqueCatalogId(modelRows, (row) => row.aa_model_id === model.id);
      for (const [field, benchmarkId, label] of fields) {
        const value = evaluations[field];
        const item = observation({
          id: `headline:${benchmarkId}:${model.id}`,
          benchmarkId,
          sourceId: model.id,
          name: model.name,
          catalogModelId: catalogId,
          value,
          unit: 'points',
          source: { ...aaSource, locator: `models[${model.id}].evaluations.${field}` },
          protocol: `${label}; Artificial Analysis API v2 model board; exact source model UUID retained`,
        });
        if (item) rows.push(item);
      }
    }
  }

  // CR-34.4: the Agentic Index is measured once per model by AA on its primary
  // configuration and relayed by OpenRouter's Benchmarks API. History keeps the measured
  // identity (the AA configuration id); the display attaches at family scope.
  if (agentic?.measured?.length) {
    const agenticSource = sourceRef({
      url: 'https://openrouter.ai/benchmarks',
      retrievedAt: agentic.retrieved_at,
      file: agentic.source_file || null,
      sha256: agentic.sha256,
      locator: 'data[source=artificial-analysis].agentic_index',
    });
    for (const row of agentic.measured) {
      // CR-933: `key` is the relay-derived measurement key and `catalog_model_id` the reviewed exact catalog row;
      // the legacy AA UUID (`aa_id`) is only present on builds that still read the retired AA feed.
      const sourceId = row.key ?? row.aa_id;
      const catalogId = row.key ? (row.catalog_model_id ?? null) : uniqueCatalogId(modelRows, (r) => r.aa_model_id === row.aa_id);
      const item = observation({
        id: `headline:aa-agentic-index::snapshot:${sourceId}`,
        benchmarkId: 'aa-agentic-index::snapshot',
        sourceId,
        name: row.name,
        catalogModelId: catalogId,
        value: row.value,
        unit: 'points',
        source: agenticSource,
        protocol: row.key
          ? `Artificial Analysis Agentic Index, relayed by OpenRouter's Benchmarks API (join via ${row.via}); one configuration measured per model, keyed by its relay source, permaslug and display name; displayed at family scope on the deterministic representative`
          : `Artificial Analysis Agentic Index, relayed by OpenRouter's Benchmarks API (join via ${row.via}); one configuration measured per model, exact AA model UUID retained; displayed at family scope on the deterministic representative`,
      });
      if (item) rows.push(item);
    }
  }

  const eciSource = epochEci ? sourceRef({    url: epochEci.source?.urls?.general,
    retrievedAt: epochEci.collected_at,
    file: files.epochEci || 'data/raw/epoch-eci.json',
    sha256: epochEci.source?.sha256?.general,
  }) : null;
  for (const model of epochEci?.models || []) {
    // Exact value pair + display name is the conservative family-scope join.
    // If more than one catalog row matches, retain the score but omit the join.
    const catalogId = uniqueCatalogId(modelRows, (row) => row.display_name === model.display_name
      || row.display_name === model.source_model_name
      || (row.benchmarks?.epoch_eci === model.general && row.benchmarks?.epoch_eci_software === model.software));
    for (const [value, benchmarkId, label, locator] of [
      [model.general, 'epoch-eci::general', 'Epoch general ECI', 'general'],
      [model.software, 'epoch-eci::software', 'Epoch Software Engineering ECI', 'software'],
    ]) {
      const item = observation({
        id: `headline:${benchmarkId}:${model.source_model_name}`,
        benchmarkId,
        sourceId: `epoch:${model.source_model_name}`,
        name: model.display_name || model.source_model_name,
        catalogModelId: catalogId,
        value,
        unit: 'points',
        source: { ...eciSource, locator: `models[${model.source_model_name}].${locator}` },
        protocol: `${label}; Epoch AI export ${epochEci.definition_version}; source model name retained`,
      });
      if (item) rows.push(item);
    }
  }

  const daSourceBase = designarena ? sourceRef({
    url: designarena.endpoint || designarena.source_url,
    retrievedAt: designarena.collected_at,
    file: files.designarena || 'data/raw/designarena.json',
    sha256: designarena.sha256,
  }) : null;
  for (const [board, payload] of Object.entries(designarena?.leaderboards || {})) {
    const benchmarkId = `designarena-${board}::snapshot`;
    for (const [index, model] of (payload.data || []).entries()) {
      const catalogId = uniqueCatalogId(modelRows, (row) => row.designarena?.[board]?.modelId === model.modelId);
      const item = observation({
        id: `headline:${benchmarkId}:${model.modelId}`,
        benchmarkId,
        sourceId: model.modelId,
        name: designarena.model_registry?.[model.modelId]?.display_name || model.modelId,
        catalogModelId: catalogId,
        value: model.elo,
        unit: 'Elo',
        source: { ...daSourceBase, locator: `leaderboards.${board}.data[${index}]` },
        protocol: `DesignArena ${board} published Elo board; exact upstream model id retained`,
      });
      if (item) rows.push(item);
    }
  }
  return rows;
}

