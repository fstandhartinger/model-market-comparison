import { after } from "next/server";
import { handleUseGo } from "../../../lib/use-go.mjs";

// First-party redirect for the Use links to decisionmodels.io; see lib/use-go.mjs (privacy rules, day label, click event).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleUseGo(request, {
    // The click event is sent after the redirect answered, so analytics can never delay or fail it.
    defer: (promise: Promise<unknown>) => { try { after(() => promise); } catch { /* the promise keeps running anyway */ } },
  });
}
