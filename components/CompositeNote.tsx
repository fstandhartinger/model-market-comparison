import Link from 'next/link';
import { AaCredit } from "./AaCredit";
import { EpochCredit } from "./EpochCredit";
export function CompositeNote({ date }: { date?: string }) {
  return <details className="bh-panel my-4 p-4 text-sm bh-muted"><summary>Composite definition · 5 slots · Coding Agent v2.1 + ECI</summary><p className="mt-2">The Composite has five equal percentile slots: Coding Agent v2.1, Epoch general ECI, Epoch Software Engineering ECI, DesignArena Web Apps (agentic) and DesignArena Full-Stack. Its Coding Agent input is the median across complete harness results in the v2.1 snapshot{date ? ` from ${date}` : ""}. Earlier versions remain separate historical observations, with no fallback into this slot. <Link className="text-accent underline" href="/benchmarks?benchmark=aa-coding-agent-index%3A%3A2.1">Explore v2.1 results</Link>. Epoch ECI is source-published at model/family scope and uses a two-benchmark minimum for the software refit; missing slots remain coverage-neutral. <AaCredit /> · <EpochCredit /></p></details>;
}
