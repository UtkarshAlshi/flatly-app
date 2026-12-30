// Saves this week's beta totals in the database and prints every saved week.
// Totals only: no names, emails or messages. See docs/OPERATIONS.md.
import { appendFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

const lines = [
  ["People who signed up", (week) => week.signed_up],
  ["Seekers with a finished profile", (week) => week.seekers_set_up],
  ["Hosts with a finished profile", (week) => week.hosts_set_up],
  ["Rooms listed", (week) => week.rooms_listed],
  ["Rooms open now", (week) => week.rooms_open],
  ["Rooms marked filled by the host", (week) => week.rooms_marked_filled],
  ["Requests sent", (week) => week.requests],
  ["Mutual connections", (week) => week.connections],
  ["Chats where both people wrote", (week) => week.two_way_chats],
  ["Messages", (week) => week.messages],
  ["People who opened flatly in the past 7 days", (week) => week.weekly_users],
  ["Average people per day, past 7 days", (week) => week.daily_users],
  [
    "Came back a week or more after joining",
    (week) =>
      week.could_return ? `${week.returned} of ${week.could_return}` : "–",
  ],
  ["Reports about people", (week) => week.reports],
];

export function weeklyTable(weeks) {
  const row = (cells) => `| ${cells.join(" | ")} |`;
  return [
    "# Flatly beta report",
    "",
    row(["", ...weeks.map((week) => week.day)]),
    row(["---", ...weeks.map(() => "---:")]),
    ...lines.map(([label, value]) => row([label, ...weeks.map(value)])),
    "",
    "Ask people for viewings arranged and rooms filled through flatly: the app does not record them. A room marked filled may have been filled another way.",
    "",
  ].join("\n");
}

async function main() {
  const url = process.env.FLATLY_SUPABASE_URL;
  const secret = process.env.FLATLY_SUPABASE_ADMIN_KEY;
  if (!url || !secret)
    throw new Error("Set the operator-only Supabase URL and admin key.");
  const client = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.rpc("save_weekly_report");
  if (error) throw new Error(`save_weekly_report failed: ${error.message}`);
  const report = weeklyTable(data);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Report failed.");
    process.exitCode = 1;
  });
