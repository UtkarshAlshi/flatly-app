import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

// Operator-only moderation console for a trusted environment.
//
//   npx tsx scripts/moderate.ts queue
//   npx tsx scripts/moderate.ts review <report-id> suspend|dismiss
//   npx tsx scripts/moderate.ts history <account-id>
//   npx tsx scripts/moderate.ts reinstate <account-id>
//
// Requires FLATLY_SUPABASE_URL and FLATLY_SUPABASE_ADMIN_KEY. Decisions also
// require FLATLY_OPERATOR, which is stored with every decision. Reports
// contain free text from users: handle the output under the restricted
// retention policy in docs/OPERATIONS.md.

export type ModerationCommand =
  | { kind: "queue" }
  | { kind: "review"; report: string; decision: "suspend" | "dismiss" }
  | { kind: "history"; account: string }
  | { kind: "reinstate"; account: string };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const usage =
  "Usage: moderate.ts queue | review <report-id> suspend|dismiss | history <account-id> | reinstate <account-id>";

export function parseModerationCommand(
  args: readonly string[],
): ModerationCommand {
  const [kind, id, decision, ...extra] = args;
  if (kind === "queue" && args.length === 1) return { kind };
  if (!id || !uuid.test(id)) throw new Error(usage);
  if (kind === "review" && !extra.length) {
    if (decision !== "suspend" && decision !== "dismiss")
      throw new Error(usage);
    return { kind, report: id.toLowerCase(), decision };
  }
  if ((kind === "history" || kind === "reinstate") && args.length === 2)
    return { kind, account: id.toLowerCase() };
  throw new Error(usage);
}

/** Decisions are attributable: the operator identifier is mandatory. */
export function operatorFor(
  command: ModerationCommand,
  value: string | undefined,
): string | null {
  if (command.kind === "queue" || command.kind === "history") return null;
  const operator = value?.trim();
  if (!operator)
    throw new Error("Set FLATLY_OPERATOR to identify who made this decision.");
  return operator;
}

async function main() {
  const command = parseModerationCommand(process.argv.slice(2));
  const operator = operatorFor(command, process.env.FLATLY_OPERATOR);
  const url = process.env.FLATLY_SUPABASE_URL;
  const secret = process.env.FLATLY_SUPABASE_ADMIN_KEY;
  if (!url || !secret)
    throw new Error("Set the operator-only Supabase URL and admin key.");
  const client = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const call = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await client.rpc(name, args);
    // Database messages here are the fixed operator-facing exceptions.
    if (error) throw new Error(`${name} failed: ${error.message}`);
    return data as unknown;
  };
  if (command.kind === "queue")
    console.log(JSON.stringify(await call("moderation_queue", {}), null, 2));
  else if (command.kind === "history")
    console.log(
      JSON.stringify(
        await call("moderation_history", { account: command.account }),
        null,
        2,
      ),
    );
  else if (command.kind === "review") {
    await call("review_report", {
      ref: command.report,
      decision: command.decision,
      operator,
    });
    console.log(`Report ${command.report} resolved: ${command.decision}.`);
  } else {
    await call("reinstate_account", { account: command.account, operator });
    console.log(`Account ${command.account} reinstated.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : usage);
    process.exitCode = 1;
  });
