import { v1863PublicationFrom, withV1863Epochs } from './jevbench-v1863-release.mjs';
import { v1862PublicationFrom, withV1862Epochs } from './jevbench-v1862-release.mjs';
import { v1861PublicationFrom, withV1861Epochs } from './jevbench-v1861-release.mjs';
import { v1860PublicationFrom, withV1860Epochs } from './jevbench-v1860-release.mjs';
import { v1859PublicationFrom, withV1859Epochs } from './jevbench-v1859-release.mjs';
import { v1858PublicationFrom, withV1858Epochs } from './jevbench-v1858-release.mjs';
import { v1857PublicationFrom, withV1857Epochs } from './jevbench-v1857-release.mjs';
import { v1856PublicationFrom, withV1856Epochs } from './jevbench-v1856-release.mjs';
import { v1855PublicationFrom, withV1855Epochs } from './jevbench-v1855-release.mjs';
import { v1854PublicationFrom, withV1854Epochs } from './jevbench-v1854-release.mjs';
import { v1853PublicationFrom, withV1853Epochs } from './jevbench-v1853-release.mjs';
import { v1852PublicationFrom, withV1852Epochs } from './jevbench-v1852-release.mjs';
import { v1851PublicationFrom, withV1851Epochs } from './jevbench-v1851-release.mjs';
import { v1850PublicationFrom, withV1850Epochs } from './jevbench-v1850-release.mjs';
import { v1849PublicationFrom, withV1849Epochs } from './jevbench-v1849-release.mjs';
import { v1848PublicationFrom, withV1848Epochs } from './jevbench-v1848-release.mjs';
import { v1847PublicationFrom, withV1847Epochs } from './jevbench-v1847-release.mjs';
import { v1846PublicationFrom, withV1846Epochs } from './jevbench-v1846-release.mjs';
import { v1845PublicationFrom, withV1845Epochs } from './jevbench-v1845-release.mjs';
import { v1844PublicationFrom, withV1844Epochs } from './jevbench-v1844-release.mjs';
import { v1843PublicationFrom, withV1843Epochs } from './jevbench-v1843-release.mjs';
import { v1842PublicationFrom, withV1842Epochs } from './jevbench-v1842-release.mjs';
import { v1841PublicationFrom, withV1841Epochs } from './jevbench-v1841-release.mjs';
import { v1840PublicationFrom, withV1840Epochs } from './jevbench-v1840-release.mjs';
import { v1839PublicationFrom, withV1839Epochs } from './jevbench-v1839-release.mjs';
import { v1838PublicationFrom, withV1838Epochs } from './jevbench-v1838-release.mjs';
import { v1837PublicationFrom, withV1837Epochs } from './jevbench-v1837-release.mjs';
import { v1836PublicationFrom, withV1836Epochs } from './jevbench-v1836-release.mjs';
import { v1835PublicationFrom, withV1835Epochs } from './jevbench-v1835-release.mjs';
import { v1834PublicationFrom, withV1834Epochs } from './jevbench-v1834-release.mjs';
import { v1833PublicationFrom, withV1833Epochs } from './jevbench-v1833-release.mjs';
import { v1832PublicationFrom, withV1832Epochs } from './jevbench-v1832-release.mjs';
import { v1831PublicationFrom, withV1831Epochs } from './jevbench-v1831-release.mjs';
// The JevBench board data path shared by JevBenchV16ReleaseRoute and the release gates: one function, so a gate checks
// exactly the rows and category cells the live pages render.
import { jevWithApiA4Rows } from './jevbench-scope.mjs';
import { withLiveCategoryCells } from './jevbench-categories.mjs';
import { withApiRerunSplits } from './jevbench-api-rerun-cells.mjs';
import { readApiFullAddenda, withApiFullAddenda, withApiFullAddendumCategories, copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { readCohortRows, jevWithCohortRows, readDrawEquating } from './jevbench-cohort-merge.mjs';
import { readCarryAdditions, withCarryAdditions } from './jevbench-carry-additions.mjs';
import { readCohortTopicCells, withCohortCategoryCells } from './jevbench-cohort-categories.mjs';
import { readJevbenchV1821ForBoard, withV1821Addendum } from './jevbench-v1821-release.mjs';
import { readJevbenchV1822ForBoard, withV1822Addendum } from './jevbench-v1822-release.mjs';
import { readJevbenchV1823ForBoard, withV1823Addendum } from './jevbench-v1823-release.mjs';
import { readJevbenchV1824ForBoard, withV1824Addendum } from './jevbench-v1824-release.mjs';
import { readJevbenchV1825ForBoard, withV1825Addendum } from './jevbench-v1825-release.mjs';
import { v1830PublicationFrom, withV1830Pricing } from './jevbench-v1830-release.mjs';
import { v1829PublicationFrom, withV1829Addendum } from './jevbench-v1829-release.mjs';
import { v1828PublicationFrom, withV1828Addendum } from './jevbench-v1828-release.mjs';
import { v1827PublicationFrom, withV1827Addendum } from './jevbench-v1827-release.mjs';
import { readJevbenchV1826ForBoard, v1826PublicationFrom, withV1826Copy } from './jevbench-v1826-release.mjs';
import { readJevbenchV1820ForBoard, withV1820Addendum } from './jevbench-v1820-release.mjs';
import { readJevbenchV1819ForBoard, withV1819Addendum } from './jevbench-v1819-release.mjs';
import { readJevbenchV1818ForBoard, withV1818Addendum } from './jevbench-v1818-release.mjs';
import { readJevbenchV1817ForBoard, withV1817Addendum } from './jevbench-v1817-release.mjs';
import { readJevbenchV1816ForBoard, withV1816Addendum } from './jevbench-v1816-release.mjs';
import { readJevbenchV1815ForBoard, withV1815Addendum } from './jevbench-v1815-release.mjs';
import { readJevbenchV1814ForBoard, withV1814Addendum } from './jevbench-v1814-release.mjs';
import { readJevbenchV1813ForBoard, withV1813Addendum } from './jevbench-v1813-release.mjs';
import { readJevbenchV1812ForBoard, withV1812Addendum } from './jevbench-v1812-release.mjs';
import { readJevbenchV1811ForBoard, withV1811Addendum } from './jevbench-v1811-release.mjs';
import { readJevbenchV1810ForBoard, withV1810Addendum } from './jevbench-v1810-release.mjs';
import { readJevbenchV189ForBoard, withV189Addendum } from './jevbench-v189-release.mjs';
import { readJevbenchV188ForBoard, withV188Addendum } from './jevbench-v188-release.mjs';
import { readJevbenchV187ForBoard, withV187Addendum } from './jevbench-v187-release.mjs';
import { readJevbenchV186ForBoard, withV186Addendum } from './jevbench-v186-release.mjs';
import { readJevbenchV185ForBoard, withV185Addendum } from './jevbench-v185-release.mjs';
import { readJevbenchV184ForBoard, withV184Addendum } from './jevbench-v184-release.mjs';
import { readJevbenchV183ForBoard, withV183Addendum } from './jevbench-v183-release.mjs';
import { readJevbenchV182ForBoard, withV182Addendum } from './jevbench-v182-release.mjs';
import { readJevbenchV181ForBoard, withV181Addendum } from './jevbench-v181-release.mjs';
import { readJevbenchV180ForBoard, withV180Addendum } from './jevbench-v180-release.mjs';
import { readJevbenchV1723ForBoard, withV1723Addendum } from './jevbench-v1723-release.mjs';
import { readJevbenchV1722ForBoard, withV1722Addendum } from './jevbench-v1722-release.mjs';
import { readJevbenchV1721ForBoard, withV1721Addendum } from './jevbench-v1721-release.mjs';
import { readJevbenchV1720ForBoard, withV1720Addendum } from './jevbench-v1720-release.mjs';
import { readJevbenchV1719ForBoard, withV1719Addendum } from './jevbench-v1719-release.mjs';
import { readJevbenchV1718ForBoard, withV1718Addendum } from './jevbench-v1718-release.mjs';
import { readJevbenchV1717ForBoard, withV1717Addendum } from './jevbench-v1717-release.mjs';
import { readJevbenchV1716ForBoard, withV1716Addendum } from './jevbench-v1716-release.mjs';
import { readJevbenchV1715ForBoard, withV1715Addendum } from './jevbench-v1715-release.mjs';
import { readJevbenchV1714ForBoard, withV1714Addendum } from './jevbench-v1714-release.mjs';
import { readJevbenchV1713ForBoard, withV1713Addendum } from './jevbench-v1713-release.mjs';
import { readJevbenchV1712ForBoard, withV1712Addendum } from './jevbench-v1712-release.mjs';
import { readJevbenchV1711ForBoard, withV1711Addendum } from './jevbench-v1711-release.mjs';
import { readJevbenchV1710ForBoard, withV1710Addendum } from './jevbench-v1710-release.mjs';
import { readJevbenchV179ForBoard, withV179Addendum } from './jevbench-v179-release.mjs';
import { readJevbenchV178ForBoard, withV178Addendum } from './jevbench-v178-release.mjs';
import { readJevbenchV177ForBoard, withV177Addendum } from './jevbench-v177-release.mjs';
import { readJevbenchV176ForBoard, withV176Addendum } from './jevbench-v176-release.mjs';
import { readJevbenchV175ForBoard, withV175Addendum } from './jevbench-v175-release.mjs';
import { readJevbenchV174ForBoard, withV174Addendum } from './jevbench-v174-release.mjs';
import { readJevbenchV173ForBoard, withV173Addendum } from './jevbench-v173-release.mjs';
import { readJevbenchV172ForBoard, withV172Addendum } from './jevbench-v172-release.mjs';
import { readJevbenchV171ForBoard, withV171Addendum } from './jevbench-v171-release.mjs';
import { readJevbenchV170ForBoard, withV170Restatement } from './jevbench-v170-release.mjs';
import { jevScopeClassifier } from './jevbench-scope.mjs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

/** live: the merged boards (/jev-models, /jev-models/api); otherwise the release as published. apiA4 is
 *  data/jevbench-api-a4-equated.json (the route imports it so the bundle carries it). */
/** restate:false returns the unchanged v1.6 chain output (what v1.7.0 restates and is bound to). */
// Build-time memo (CR-729, v1.8.8): every live page of `next build` assembles the whole board, and each release reader in the
// chain below re-validates its full predecessor chain, so the build cost grows with the square of the release count (v1.8.8
// reached the 2,400 s gate). Inside `next build` only (NEXT_PHASE), one assembled board per exact input fingerprint is kept per
// worker process and every caller gets a deep copy. Tests, gates and the runtime server never set NEXT_PHASE and keep the
// uncached path, which validates every release on every call.
const BOARD_BUILD_CACHE = new Map();
const boardBuildCacheOn = () => process.env.NEXT_PHASE === 'phase-production-build';
const boardFingerprint = ({ release, previous, live, apiA4, root = process.cwd(), restate = true, archive = false }) =>
  createHash('sha256').update(JSON.stringify([String(root), Boolean(live), Boolean(restate), archive, release, previous ?? null, apiA4 ?? null])).digest('hex');
export async function assembleJevBoard(args) {
  if (!boardBuildCacheOn() || !args?.live) return assembleJevBoardUncached(args);
  const key = boardFingerprint(args);
  if (!BOARD_BUILD_CACHE.has(key)) { const p = assembleJevBoardUncached(args); BOARD_BUILD_CACHE.set(key, p); p.catch(() => BOARD_BUILD_CACHE.delete(key)); }
  return copyAssembledBoard(await BOARD_BUILD_CACHE.get(key));
}
/** The memo's deep copy. structuredClone drops WeakMap membership, so the copy's categories must get the row-pool bounds of
 *  the original back; otherwise every live page built by `next build` shows the frozen v1.6.1 cells and the carried
 *  fresh-draw rows lose their topic and use-case cells (v1.8.8/v1.8.9 low-sample caveat regression, fixed in v1.8.10). */
export function copyAssembledBoard(board) {
  const copy = structuredClone(board);
  if (board?.categories) copyRowPoolCategoryBounds(board.categories, copy.categories);
  return copy;
}
async function assembleJevBoardUncached({ release, previous, live, apiA4, root = process.cwd(), restate = true, archive = false }) {
  const { artifact: release_, categories: releaseCategories, carry: releaseCarry } = release;
  if (!live || release_.revision !== 'v1.6.1') return { merged: release_, categories: releaseCategories, published: release_, publishedCarry: releaseCarry, addenda: { schema_version: 1, kind: 'jevbench-api-full-addenda', entries: [] }, live: false };
  // v1.7.7 (Florian 6 Oct 2026, Part 12b): on the live boards the API lane's full A4 u P re-run rows (equated) join the
  // release as measured API offerings and leave the dated carry; archived release pages show the release as published.
  const a4Meta = new Map([...previous.artifact.systems, ...releaseCarry.rows].map((r) => [r.key, r]));
  const addenda = await readApiFullAddenda(root);
  const historicalMerged = jevWithApiA4Rows(release_, withApiRerunSplits(apiA4), a4Meta);
  const withAddenda = addenda.entries.length ? withApiFullAddenda(historicalMerged, addenda) : historicalMerged;
  // Florian 10 Oct 2026: one merged board. Systems measured on a fresh draw after v1.6.1 join the live boards from their
  // own validated cohort publication, tagged with their draw and put on this scale by the draw's anchor offset.
  const cohort = await readCohortRows(root);
  const merged = jevWithCohortRows(withAddenda, cohort);
  // v1.7.12 (Part B): the live boards show language/use-case cells with the sealed L1/L2 supplements.
  // Standing rule (Florian 16 Oct 2026): rows from fresh draws show their own draw's topic, use-case and language cells.
  const categories = withCohortCategoryCells(withApiFullAddendumCategories(withLiveCategoryCells(releaseCategories), addenda), cohort, await readCohortTopicCells(root));
  const measured = new Set(merged.systems.map((s) => s.key));
  const published = { ...merged, not_measured: merged.not_measured.filter((r) => !measured.has(r.key)) };
  // 12 Oct 2026: dated v1.5-method rows listed after the frozen carry (live boards only).
  const carryBase = withCarryAdditions(releaseCarry, await readCarryAdditions(root), measured);
  const publishedCarry = { ...carryBase, rows: carryBase.rows.filter((r) => !measured.has(r.key)) };
  const chain = { merged, categories, published, publishedCarry, addenda, live: true };
  // v1.7.0 (10 s rule): the whole-board restatement. It is applied only for a PASS-reviewed publication and only after it proves it is bound to exactly this chain output.
  const v170 = restate ? await readJevbenchV170ForBoard(root) : null;
  if (!v170) return chain;
  const isApi = jevScopeClassifier(published.systems, publishedCarry.rows, previous.artifact.systems, previous.artifact.not_measured);
  const releaseSha256 = createHash('sha256').update(await readFile(path.join(root, 'data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-results.json'))).digest('hex');
  const restated = await withV170Restatement({ merged, published, categories, publishedCarry, isApi, releaseSha256, chainLatestRelease: await readChainLatestRelease(release_.revision, root) }, v170);
  const current = { ...chain, ...restated, method: v170.artifact.method };
  const v171 = await readJevbenchV171ForBoard(root);
  const throughV171 = v171 ? withV171Addendum(current, v171) : current;
  const v172 = await readJevbenchV172ForBoard(root);
  const throughV172 = v172 ? withV172Addendum(throughV171, v172) : throughV171;
  const v173 = await readJevbenchV173ForBoard(root);
  const throughV173 = v173 ? withV173Addendum(throughV172, v173) : throughV172;
  const v174 = await readJevbenchV174ForBoard(root);
  const throughV174 = v174 ? withV174Addendum(throughV173, v174) : throughV173;
  const v175 = await readJevbenchV175ForBoard(root);
  const throughV175 = v175 ? withV175Addendum(throughV174, v175) : throughV174;
  const v176 = await readJevbenchV176ForBoard(root);
  const throughV176 = v176 ? withV176Addendum(throughV175, v176) : throughV175;
  const v177 = await readJevbenchV177ForBoard(root);
  const throughV177 = v177 ? withV177Addendum(throughV176, v177) : throughV176;
  const v178 = await readJevbenchV178ForBoard(root);
  const throughV178 = v178 ? withV178Addendum(throughV177, v178) : throughV177;
  const v179 = await readJevbenchV179ForBoard(root);
  const throughV179 = v179 ? withV179Addendum(throughV178, v179) : throughV178;
  const v1710 = await readJevbenchV1710ForBoard(root);
  const throughV1710 = v1710 ? withV1710Addendum(throughV179, v1710) : throughV179;
  const v1711 = await readJevbenchV1711ForBoard(root);
  const throughV1711 = v1711 ? withV1711Addendum(throughV1710, v1711) : throughV1710;
  const v1712 = await readJevbenchV1712ForBoard(root);
  const throughV1712 = v1712 ? withV1712Addendum(throughV1711, v1712) : throughV1711;
  const v1713 = await readJevbenchV1713ForBoard(root);
  const throughV1713 = v1713 ? withV1713Addendum(throughV1712, v1713) : throughV1712;
  const v1714 = await readJevbenchV1714ForBoard(root);
  const throughV1714 = v1714 ? withV1714Addendum(throughV1713, v1714) : throughV1713;
  const v1715 = await readJevbenchV1715ForBoard(root);
  const throughV1715 = v1715 ? withV1715Addendum(throughV1714, v1715) : throughV1714;
  const v1716 = await readJevbenchV1716ForBoard(root);
  const throughV1716 = v1716 ? withV1716Addendum(throughV1715, v1716) : throughV1715;
  const v1717 = await readJevbenchV1717ForBoard(root);
  const throughV1717 = v1717 ? withV1717Addendum(throughV1716, v1717) : throughV1716;
  const v1718 = await readJevbenchV1718ForBoard(root);
  const throughV1718 = v1718 ? withV1718Addendum(throughV1717, v1718) : throughV1717;
  const v1719 = await readJevbenchV1719ForBoard(root);
  const throughV1719 = v1719 ? withV1719Addendum(throughV1718, v1719) : throughV1718;
  const v1720 = await readJevbenchV1720ForBoard(root);
  const throughV1720 = v1720 ? withV1720Addendum(throughV1719, v1720) : throughV1719;
  const v1721 = await readJevbenchV1721ForBoard(root);
  const throughV1721 = v1721 ? withV1721Addendum(throughV1720, v1721) : throughV1720;
  const v1722 = await readJevbenchV1722ForBoard(root);
  const throughV1722 = v1722 ? withV1722Addendum(throughV1721, v1722) : throughV1721;
  const v1723 = await readJevbenchV1723ForBoard(root);
  const throughV1723 = v1723 ? withV1723Addendum(throughV1722, v1723) : throughV1722;
  const v180 = await readJevbenchV180ForBoard(root);
  const throughV180 = v180 ? withV180Addendum(throughV1723, v180) : throughV1723;
  const v181 = await readJevbenchV181ForBoard(root);
  const throughV181 = v181 ? withV181Addendum(throughV180, v181) : throughV180;
  const v182 = await readJevbenchV182ForBoard(root);
  const throughV182 = v182 ? withV182Addendum(throughV181, v182) : throughV181;
  const v183 = await readJevbenchV183ForBoard(root);
  const throughV183 = v183 ? withV183Addendum(throughV182, v183) : throughV182;
  const v184 = await readJevbenchV184ForBoard(root);
  const throughV184 = v184 ? withV184Addendum(throughV183, v184) : throughV183;
  const v185 = await readJevbenchV185ForBoard(root);
  const throughV185 = v185 ? withV185Addendum(throughV184, v185) : throughV184;
  const v186 = await readJevbenchV186ForBoard(root);
  const throughV186 = v186 ? withV186Addendum(throughV185, v186) : throughV185;
  const v187 = await readJevbenchV187ForBoard(root);
  const throughV187 = v187 ? withV187Addendum(throughV186, v187) : throughV186;
  const v188 = await readJevbenchV188ForBoard(root);
  const throughV188 = v188 ? withV188Addendum(throughV187, v188) : throughV187;
  const v189 = await readJevbenchV189ForBoard(root);
  const throughV189 = v189 ? withV189Addendum(throughV188, v189) : throughV188;
  const v1810 = await readJevbenchV1810ForBoard(root);
  const throughV1810 = v1810 ? withV1810Addendum(throughV189, v1810) : throughV189;
  const v1811 = await readJevbenchV1811ForBoard(root);
  const throughV1811 = v1811 ? withV1811Addendum(throughV1810, v1811) : throughV1810;
  const v1812 = await readJevbenchV1812ForBoard(root);
  const throughV1812 = v1812 ? withV1812Addendum(throughV1811, v1812) : throughV1811;
  const v1813 = await readJevbenchV1813ForBoard(root);
  const throughV1813 = v1813 ? withV1813Addendum(throughV1812, v1813) : throughV1812;
  const v1814 = await readJevbenchV1814ForBoard(root);
  const throughV1814 = v1814 ? withV1814Addendum(throughV1813, v1814) : throughV1813;
  const v1815 = await readJevbenchV1815ForBoard(root);
  const throughV1815 = v1815 ? withV1815Addendum(throughV1814, v1815) : throughV1814;
  const v1816 = await readJevbenchV1816ForBoard(root);
  const throughV1816 = v1816 ? withV1816Addendum(throughV1815, v1816) : throughV1815;
  const v1817 = await readJevbenchV1817ForBoard(root);
  const throughV1817 = v1817 ? withV1817Addendum(throughV1816, v1817) : throughV1816;
  const v1818 = await readJevbenchV1818ForBoard(root);
  const throughV1818 = v1818 ? withV1818Addendum(throughV1817, v1818) : throughV1817;
  const v1819 = await readJevbenchV1819ForBoard(root);
  const throughV1819 = v1819 ? withV1819Addendum(throughV1818, v1819) : throughV1818;
  const v1820 = await readJevbenchV1820ForBoard(root);
  const throughV1820 = v1820 ? withV1820Addendum(throughV1819, v1820) : throughV1819;
  const v1821 = await readJevbenchV1821ForBoard(root);
  const throughV1821 = v1821 ? withV1821Addendum(throughV1820, v1821) : throughV1820;
  const v1822 = await readJevbenchV1822ForBoard(root);
  const throughV1822 = v1822 ? withV1822Addendum(throughV1821, v1822) : throughV1821;
  const v1823 = await readJevbenchV1823ForBoard(root);
  const throughV1823 = v1823 ? withV1823Addendum(throughV1822, v1823) : throughV1822;
  const v1824 = await readJevbenchV1824ForBoard(root);
  const throughV1824 = v1824 ? withV1824Addendum(throughV1823, v1824) : throughV1823;
  const v1825 = await readJevbenchV1825ForBoard(root);
  if (!v1825) return throughV1824;
  const throughV1825 = withV1825Addendum(throughV1824, v1825);
  const v1826 = v1826PublicationFrom(v1825);
  if (!v1826) return throughV1825;
  const throughV1826 = withV1826Copy(throughV1825, v1826);
  const v1827 = await v1827PublicationFrom(v1826, root);
  if (!v1827) return throughV1826;
  const throughV1827 = withV1827Addendum(throughV1826, v1827);
  // Archive adapters apply v1.8.28 to their own release. Its row-pool bounds
  // must enter there so earlier archives keep their frozen category views.
  if (archive) return throughV1827;
  const v1828 = await v1828PublicationFrom(v1827, root);
  if (!v1828) return throughV1827;
  const throughV1828 = withV1828Addendum(throughV1827, v1828);
  const v1829 = await v1829PublicationFrom(v1828, root);
  if (!v1829) return throughV1828;
  const throughV1829 = withV1829Addendum(throughV1828, v1829);
  const v1830 = await v1830PublicationFrom(v1829, root);
  if (!v1830) return throughV1829;
  const throughV1830 = withV1830Pricing(throughV1829, v1830);
  const v1831 = await v1831PublicationFrom(v1830, root);
  if (!v1831) return throughV1830;
  const throughV1831 = withV1831Epochs(throughV1830, v1831);
  const v1832 = await v1832PublicationFrom(v1831, root);
  if (!v1832) return throughV1831;
  const throughV1832 = withV1832Epochs(throughV1831, v1832);
  const v1833 = await v1833PublicationFrom(v1832, root);
  if (!v1833) return throughV1832;
  const throughV1833 = withV1833Epochs(throughV1832, v1833);
  const v1834 = await v1834PublicationFrom(v1833, root);
  if (!v1834) return throughV1833;
  const throughV1834 = withV1834Epochs(throughV1833, v1834);
  const v1835 = await v1835PublicationFrom(v1834, root);
  if (!v1835) return throughV1834;
  const throughV1835 = withV1835Epochs(throughV1834, v1835);
  const v1836 = await v1836PublicationFrom(v1835, root);
  if (!v1836) return throughV1835;
  const throughV1836 = withV1836Epochs(throughV1835, v1836);
  const v1837 = await v1837PublicationFrom(v1836, root);
  if (!v1837) return throughV1836;
  const throughV1837 = withV1837Epochs(throughV1836, v1837);
  const v1838 = await v1838PublicationFrom(v1837, root);
  if (!v1838) return throughV1837;
  const throughV1838 = withV1838Epochs(throughV1837, v1838);
  const v1839 = await v1839PublicationFrom(v1838, root);
  if (!v1839) return throughV1838;
  const throughV1839 = withV1839Epochs(throughV1838, v1839);
  const v1840 = await v1840PublicationFrom(v1839, root);
  if (!v1840) return throughV1839;
  const throughV1840 = withV1840Epochs(throughV1839, v1840);
  const v1841 = await v1841PublicationFrom(v1840, root);
  if (!v1841) return throughV1840;
  const throughV1841 = withV1841Epochs(throughV1840, v1841);
  const v1842 = await v1842PublicationFrom(v1841, root);
  if (!v1842) return throughV1841;
  const throughV1842 = withV1842Epochs(throughV1841, v1842);
  const v1843 = await v1843PublicationFrom(v1842, root);
  if (!v1843) return throughV1842;
  const throughV1843 = withV1843Epochs(throughV1842, v1843);
  const v1844 = await v1844PublicationFrom(v1843, root);
  if (!v1844) return throughV1843;
  const throughV1844 = withV1844Epochs(throughV1843, v1844);
  const v1845 = await v1845PublicationFrom(v1844, root);
  if (!v1845) return throughV1844;
  const throughV1845 = withV1845Epochs(throughV1844, v1845);
  const v1846 = await v1846PublicationFrom(v1845, root);
  if (!v1846) return throughV1845;
  const throughV1846 = withV1846Epochs(throughV1845, v1846);
  const v1847 = await v1847PublicationFrom(v1846, root);
  if (!v1847) return throughV1846;
  const throughV1847 = withV1847Epochs(throughV1846, v1847);
  const v1848 = await v1848PublicationFrom(v1847, root);
  if (!v1848) return throughV1847;
  const throughV1848 = withV1848Epochs(throughV1847, v1848);
  const v1849 = await v1849PublicationFrom(v1848, root);
  if (!v1849) return throughV1848;
  const throughV1849 = withV1849Epochs(throughV1848, v1849);
  const v1850 = await v1850PublicationFrom(v1849, root);
  if (!v1850) return throughV1849;
  const throughV1850 = withV1850Epochs(throughV1849, v1850);
  const v1851 = await v1851PublicationFrom(v1850, root);
  if (!v1851) return throughV1850;
  const throughV1851 = withV1851Epochs(throughV1850, v1851);
  const v1852 = await v1852PublicationFrom(v1851, root);
  if (!v1852) return throughV1851;
  const throughV1852 = withV1852Epochs(throughV1851, v1852);
  const v1853 = await v1853PublicationFrom(v1852, root);
  if (!v1853) return throughV1852;
  const throughV1853 = withV1853Epochs(throughV1852, v1853);
  const v1854 = await v1854PublicationFrom(v1853, root);
  if (!v1854) return throughV1853;
  const throughV1854 = withV1854Epochs(throughV1853, v1854);
  const v1855 = await v1855PublicationFrom(v1854, root);
  if (!v1855) return throughV1854;
  const throughV1855 = withV1855Epochs(throughV1854, v1855);
  const v1856 = await v1856PublicationFrom(v1855, root);
  if (!v1856) return throughV1855;
  const throughV1856 = withV1856Epochs(throughV1855, v1856);
  const v1857 = await v1857PublicationFrom(v1856, root);
  if (!v1857) return throughV1856;
  const throughV1857 = withV1857Epochs(throughV1856, v1857);
  const v1858 = await v1858PublicationFrom(v1857, root);
  if (!v1858) return throughV1857;
  const throughV1858 = withV1858Epochs(throughV1857, v1858);
  const v1859 = await v1859PublicationFrom(v1858, root);
  if (!v1859) return throughV1858;
  const throughV1859 = withV1859Epochs(throughV1858, v1859);
  const v1860 = await v1860PublicationFrom(v1859, root);
  if (!v1860) return throughV1859;
  const throughV1860 = withV1860Epochs(throughV1859, v1860);
  const v1861 = await v1861PublicationFrom(v1860, root);
  if (!v1861) return throughV1860;
  const throughV1861 = withV1861Epochs(throughV1860, v1861);
  const v1862 = await v1862PublicationFrom(v1861, root);
  if (!v1862) return throughV1861;
  const throughV1862 = withV1862Epochs(throughV1861, v1862);
  const v1863 = await v1863PublicationFrom(v1862, root);
  return v1863 ? withV1863Epochs(throughV1862, v1863) : throughV1862;
}

const releaseParts = (v) => String(v).replace(/^v/, '').split('.').map(Number);
const releaseNewer = (a, b) => {
  const x = releaseParts(a), y = releaseParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; }
  return false;
};

/** Newest JevBench release on the live board: the newest `latest_release` in the draw-equating table (the table the cohort
 *  reader walks), never older than the base release. No hard-coded version list. */
export async function readChainLatestRelease(baseRelease, root = process.cwd()) {
  const { draws } = await readDrawEquating(root);
  return [baseRelease, ...draws.filter((d) => d.joins_via !== 'v1.7-addendum').map((d) => d.latest_release)].reduce((a, b) => (releaseNewer(b, a) ? b : a));
}

/** The newest release of the live board: v1.7.0 once its restatement is published, else the newest v1.6.x of the chain. */
export async function readLatestJevbenchRelease(baseRelease, root = process.cwd()) {
  const v1826 = await readJevbenchV1826ForBoard(root);
  if (v1826) {
    const v1827 = await v1827PublicationFrom(v1826, root);
    if (!v1827) return 'v1.8.26';
    const v1828 = await v1828PublicationFrom(v1827, root);
    if (!v1828) return 'v1.8.27';
    const v1829 = await v1829PublicationFrom(v1828, root);
    if (!v1829) return 'v1.8.28';
    const v1830 = await v1830PublicationFrom(v1829, root);
    if (!v1830) return 'v1.8.29';
    const v1831 = await v1831PublicationFrom(v1830, root);
    if (!v1831) return 'v1.8.30';
    const v1832 = await v1832PublicationFrom(v1831, root);
    if (!v1832) return 'v1.8.31';
    const v1833 = await v1833PublicationFrom(v1832, root);
    if (!v1833) return 'v1.8.32';
    const v1834 = await v1834PublicationFrom(v1833, root);
    if (!v1834) return 'v1.8.33';
    const v1835 = await v1835PublicationFrom(v1834, root);
    if (!v1835) return 'v1.8.34';
    const v1836 = await v1836PublicationFrom(v1835, root);
    if (!v1836) return 'v1.8.35';
    const v1837 = await v1837PublicationFrom(v1836, root);
    if (!v1837) return 'v1.8.36';
    const v1838 = await v1838PublicationFrom(v1837, root);
    if (!v1838) return 'v1.8.37';
    const v1839 = await v1839PublicationFrom(v1838, root);
    if (!v1839) return 'v1.8.38';
    const v1840 = await v1840PublicationFrom(v1839, root);
    if (!v1840) return 'v1.8.39';
    const v1841 = await v1841PublicationFrom(v1840, root);
    if (!v1841) return 'v1.8.40';
    const v1842 = await v1842PublicationFrom(v1841, root);
    if (!v1842) return 'v1.8.41';
    const v1843 = await v1843PublicationFrom(v1842, root);
    if (!v1843) return 'v1.8.42';
    const v1844 = await v1844PublicationFrom(v1843, root);
    if (!v1844) return 'v1.8.43';
    const v1845 = await v1845PublicationFrom(v1844, root);
    if (!v1845) return 'v1.8.44';
    const v1846 = await v1846PublicationFrom(v1845, root);
    if (!v1846) return 'v1.8.45';
    const v1847 = await v1847PublicationFrom(v1846, root);
    if (!v1847) return 'v1.8.46';
    const v1848 = await v1848PublicationFrom(v1847, root);
    if (!v1848) return 'v1.8.47';
    const v1849 = await v1849PublicationFrom(v1848, root);
    if (!v1849) return 'v1.8.48';
    const v1850 = await v1850PublicationFrom(v1849, root);
    if (!v1850) return 'v1.8.49';
    const v1851 = await v1851PublicationFrom(v1850, root);
    if (!v1851) return 'v1.8.50';
    const v1852 = await v1852PublicationFrom(v1851, root);
    if (!v1852) return 'v1.8.51';
    const v1853 = await v1853PublicationFrom(v1852, root);
    if (!v1853) return 'v1.8.52';
    const v1854 = await v1854PublicationFrom(v1853, root);
    if (!v1854) return 'v1.8.53';
    const v1855 = await v1855PublicationFrom(v1854, root);
    if (!v1855) return 'v1.8.54';
    const v1856 = await v1856PublicationFrom(v1855, root);
    if (!v1856) return 'v1.8.55';
    const v1857 = await v1857PublicationFrom(v1856, root);
    if (!v1857) return 'v1.8.56';
    const v1858 = await v1858PublicationFrom(v1857, root);
    if (!v1858) return 'v1.8.57';
    const v1859 = await v1859PublicationFrom(v1858, root);
    if (!v1859) return 'v1.8.58';
    const v1860 = await v1860PublicationFrom(v1859, root);
    if (!v1860) return 'v1.8.59';
    const v1861 = await v1861PublicationFrom(v1860, root);
    if (!v1861) return 'v1.8.60';
    const v1862 = await v1862PublicationFrom(v1861, root);
    if (!v1862) return 'v1.8.61';
    return await v1863PublicationFrom(v1862, root) ? 'v1.8.63' : 'v1.8.62';
  }
  return (await readJevbenchV1825ForBoard(root)) ? 'v1.8.25' : (await readJevbenchV1824ForBoard(root)) ? 'v1.8.24' : (await readJevbenchV1823ForBoard(root)) ? 'v1.8.23' : (await readJevbenchV1822ForBoard(root)) ? 'v1.8.22' : (await readJevbenchV1821ForBoard(root)) ? 'v1.8.21' : (await readJevbenchV1820ForBoard(root)) ? 'v1.8.20' : (await readJevbenchV1819ForBoard(root)) ? 'v1.8.19' : (await readJevbenchV1818ForBoard(root)) ? 'v1.8.18' : (await readJevbenchV1817ForBoard(root)) ? 'v1.8.17' : (await readJevbenchV1816ForBoard(root)) ? 'v1.8.16' : (await readJevbenchV1815ForBoard(root)) ? 'v1.8.15' : (await readJevbenchV1814ForBoard(root)) ? 'v1.8.14' : (await readJevbenchV1813ForBoard(root)) ? 'v1.8.13' : (await readJevbenchV1812ForBoard(root)) ? 'v1.8.12' : (await readJevbenchV1811ForBoard(root)) ? 'v1.8.11' : (await readJevbenchV1810ForBoard(root)) ? 'v1.8.10' : (await readJevbenchV189ForBoard(root)) ? 'v1.8.9' : (await readJevbenchV188ForBoard(root)) ? 'v1.8.8' : (await readJevbenchV187ForBoard(root)) ? 'v1.8.7' : (await readJevbenchV186ForBoard(root)) ? 'v1.8.6' : (await readJevbenchV185ForBoard(root)) ? 'v1.8.5' : (await readJevbenchV184ForBoard(root)) ? 'v1.8.4' : (await readJevbenchV183ForBoard(root)) ? 'v1.8.3' : (await readJevbenchV182ForBoard(root)) ? 'v1.8.2' : (await readJevbenchV181ForBoard(root)) ? 'v1.8.1' : (await readJevbenchV180ForBoard(root)) ? 'v1.8.0' : (await readJevbenchV1723ForBoard(root)) ? 'v1.7.23' : (await readJevbenchV1722ForBoard(root)) ? 'v1.7.22' : (await readJevbenchV1721ForBoard(root)) ? 'v1.7.21' : (await readJevbenchV1720ForBoard(root)) ? 'v1.7.20' : (await readJevbenchV1719ForBoard(root)) ? 'v1.7.19' : (await readJevbenchV1718ForBoard(root)) ? 'v1.7.18' : (await readJevbenchV1717ForBoard(root)) ? 'v1.7.17' : (await readJevbenchV1716ForBoard(root)) ? 'v1.7.16' : (await readJevbenchV1715ForBoard(root)) ? 'v1.7.15' : (await readJevbenchV1714ForBoard(root)) ? 'v1.7.14' : (await readJevbenchV1713ForBoard(root)) ? 'v1.7.13' : (await readJevbenchV1712ForBoard(root)) ? 'v1.7.12' : (await readJevbenchV1711ForBoard(root)) ? 'v1.7.11' : (await readJevbenchV1710ForBoard(root)) ? 'v1.7.10' : (await readJevbenchV179ForBoard(root)) ? 'v1.7.9' : (await readJevbenchV178ForBoard(root)) ? 'v1.7.8' : (await readJevbenchV177ForBoard(root)) ? 'v1.7.7' : (await readJevbenchV176ForBoard(root)) ? 'v1.7.6' : (await readJevbenchV175ForBoard(root)) ? 'v1.7.5' : (await readJevbenchV174ForBoard(root)) ? 'v1.7.4' : (await readJevbenchV173ForBoard(root)) ? 'v1.7.3' : (await readJevbenchV172ForBoard(root)) ? 'v1.7.2' : (await readJevbenchV171ForBoard(root)) ? 'v1.7.1' : (await readJevbenchV170ForBoard(root)) ? 'v1.7.0' : readChainLatestRelease(baseRelease, root);
}
