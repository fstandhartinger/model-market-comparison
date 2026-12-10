import assert from 'node:assert/strict';
import { register } from 'node:module';
import { after, before, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CURRENT_JEVBENCH_VERSION } from '../lib/jevbench-current.mjs';
import { readLatestJevbenchRelease } from '../lib/jevbench-live-board.mjs';
import { jevbenchRelease } from '../lib/jevbench-releases.mjs';

register('./jevbench-archive-loader-hooks.mjs', import.meta.url);
const { JevBenchV16ReleaseRoute } = await import('../components/JevBenchV16ReleaseRoute.tsx');
const previousPhase = process.env.NEXT_PHASE;
before(() => { process.env.NEXT_PHASE = 'phase-production-build'; });
after(() => {
  if (previousPhase === undefined) delete process.env.NEXT_PHASE;
  else process.env.NEXT_PHASE = previousPhase;
});

test('each live board header dates the published release shown by the feed', async () => {
  const version = await readLatestJevbenchRelease(CURRENT_JEVBENCH_VERSION);
  const release = jevbenchRelease(version);
  assert.ok(release, `missing release history for ${version}`);

  for (const scope of ['open', 'api', 'all']) {
    const page = await JevBenchV16ReleaseRoute({ live: true, scope });
    const markup = renderToStaticMarkup(page.props.children[0]);
    const expected = `${version} released <time dateTime="${release.date}">${release.date}</time>`;
    assert.ok(markup.includes(expected), `${scope} header should show ${expected}`);
  }
});
