import assert from "node:assert/strict";
import test from "node:test";
import { weeklyTable } from "../scripts/weekly-report.mjs";

test("the weekly report has one column per saved week", () => {
  const first = {
    day: "2027-02-01",
    signed_up: 12,
    seekers_set_up: 7,
    hosts_set_up: 4,
    rooms_listed: 4,
    rooms_open: 4,
    rooms_marked_filled: 0,
    requests: 9,
    connections: 3,
    two_way_chats: 2,
    messages: 21,
    weekly_users: 11,
    daily_users: 4.3,
    could_return: 0,
    returned: 0,
    reports: 0,
  };
  const table: string = weeklyTable([
    first,
    {
      ...first,
      day: "2027-02-08",
      signed_up: 20,
      could_return: 12,
      returned: 7,
    },
  ]);
  assert.match(table, /^\|  \| 2027-02-01 \| 2027-02-08 \|$/m);
  assert.match(table, /^\| People who signed up \| 12 \| 20 \|$/m);
  assert.match(table, /^\| Came back .* \| – \| 7 of 12 \|$/m);
  assert.doesNotMatch(table, /undefined/);
});
