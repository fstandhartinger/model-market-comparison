import Link from "next/link";

// CR-847: server-rendered internal links to popular JevBench model pages on the five core
// catalog routes whose main tables load via deferred JSON. Selection refreshed from the
// 24 Dec 2026 Use-click report (qoder-decision-1 is the canonical slug for starlord-27b-v2.4).
export const POPULAR_MODEL_LINKS = [
  { href: "/jev-models/qoder-decision-1", label: "Qoder Decision 1" },
  { href: "/jev-models/h2o-lightning-27b-v2.0-jevbench", label: "H2O-Lightning-27B v2.0 (JevBench mode)" },
  { href: "/jev-models/strands-decider-31b-gemma4-v2-2611", label: "Strands Decider v2 31B" },
  { href: "/jev-models/torchcast-decision-31b-v1.0", label: "Torchcast Decision 31B v1.0" },
] as const;

export function PopularModelLinks() {
  return (
    <nav aria-label="Popular Jev-compatible model pages" className="mt-8 border-t border-line pt-4">
      <h2 className="mb-2 text-sm font-semibold text-gray-300">Explore popular Jev-compatible models</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {POPULAR_MODEL_LINKS.map((model) => (
          <li key={model.href}>
            <Link href={model.href} className="text-accent underline underline-offset-2">
              {model.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
