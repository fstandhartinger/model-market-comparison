// CR-847: the five core catalog pages server-render direct internal links to canonical
// JevBench model pages so crawlers and visitors can reach them without deferred JSON.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isRedirectedJevPath } from "../lib/jev-system-slug.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("CR-847: PopularModelLinks uses four unique, non-redirected JevBench model paths", () => {
  const src = read("components/PopularModelLinks.tsx");
  const hrefs = [...src.matchAll(/href:\s*"(\/jev-models\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(hrefs.length, 4, "expected four popular model links");
  assert.equal(new Set(hrefs).size, 4, "links must be unique");
  for (const href of hrefs) {
    assert.equal(isRedirectedJevPath(href), false, `${href} must be a canonical non-redirected path`);
  }
});

test("CR-847: all five core catalog pages render PopularModelLinks in their server shell", () => {
  const pages = [
    "app/page.tsx",
    "app/benchmarks/page.tsx",
    "app/compare/page.tsx",
    "app/charts/page.tsx",
    "app/scatter/page.tsx",
  ];
  for (const page of pages) {
    const src = read(page);
    assert.match(src, /import\s*\{\s*PopularModelLinks\s*\}\s*from\s*["']\.\.\/(?:\.\.\/)?components\/PopularModelLinks["']/, `${page} imports PopularModelLinks`);
    const count = (src.match(/<PopularModelLinks\s*\/>/g) || []).length;
    const expected = page === "app/benchmarks/page.tsx" ? 2 : 1;
    assert.equal(count, expected, `${page} renders <PopularModelLinks /> ${expected} time(s)`);
  }
});
