import { test } from "node:test";
import assert from "node:assert/strict";
import {
  day,
  newListing,
  newProfile,
  startDay,
  type Answers,
  type Answer,
} from "../src/domain/model";
import { essentials } from "../src/domain/questions";
import { compatibility } from "../src/domain/matching";
import { compatibilitySummary } from "../src/features/compatibility-summary";

function setup() {
  const answers = (): Answers =>
    Object.fromEntries(
      essentials.map((q) => [
        q.id,
        {
          habit: q.choices[0],
          wants: q.choices[0],
          importance: "flexible",
          share: true,
        } satisfies Answer,
      ]),
    );
  const seeker = {
    ...newProfile("a"),
    city: "Pune",
    localities: ["Baner"],
    answers: answers(),
  };
  const host = {
    ...newProfile("b"),
    role: "host" as const,
    answers: answers(),
  };
  const listing = {
    ...newListing("b", "Pune"),
    locality: "Baner",
    status: "active" as const,
  };
  return { seeker, host, listing };
}
test("perfect alignment is symmetric", () => {
  const { seeker, host, listing } = setup();
  assert.equal(compatibility(seeker, host, listing).score, 100);
  assert.equal(compatibility(host, seeker, listing).score, 100);
});
test("one-sided guest disagreement carries more weight when important", () => {
  const { seeker, host, listing } = setup();
  host.answers.guests.habit = "Often";
  const flexible = compatibility(seeker, host, listing).score!;
  seeker.answers.guests.importance = "important";
  assert.ok(compatibility(seeker, host, listing).score! < flexible);
});
test("mutual disagreement receives a lower score", () => {
  const { seeker, host, listing } = setup();
  host.answers.guests.habit = "Often";
  const oneSide = compatibility(seeker, host, listing).score!;
  host.answers.guests.wants = "Often";
  assert.ok(compatibility(seeker, host, listing).score! < oneSide);
});
test("a private smoking dealbreaker suppresses the score and answer", () => {
  const { seeker, host, listing } = setup();
  host.answers.smoke.habit = "Allowed";
  seeker.answers.smoke.importance = "essential";
  seeker.answers.smoke.share = false;
  const fit = compatibility(seeker, host, listing);
  assert.equal(fit.score, null);
  assert.deepEqual(fit.conflicts, ["A private non-negotiable differs"]);
  assert.ok(!fit.details.some((detail) => detail.label.includes("Smoking")));
});
test("sparse answers yield no score", () => {
  const { seeker, host, listing } = setup();
  host.answers = {};
  assert.equal(compatibility(seeker, host, listing).score, null);
});
test("budget and availability are independently enforced", () => {
  const { seeker, host, listing } = setup();
  listing.rent = 99999;
  listing.available = day(60);
  assert.deepEqual(compatibility(seeker, host, listing).conflicts, [
    "Rent is over budget",
    "Move-in dates don’t overlap",
  ]);
});
test("blocked pairs disclose no breakdown", () => {
  const { seeker, host, listing } = setup();
  assert.deepEqual(compatibility(seeker, host, listing, true), {
    score: null,
    coverage: 0,
    conflicts: ["Connection unavailable"],
    details: [],
  });
});

test("private answers can produce an estimate without any shared details", () => {
  const { seeker, host, listing } = setup();
  for (const answer of Object.values(seeker.answers)) answer.share = false;
  host.answers.guests.habit = "Often";
  const fit = compatibility(seeker, host, listing);
  assert.ok(fit.score !== null && fit.score < 100);
  assert.deepEqual(fit.details, []);
  const demo = compatibilitySummary(fit, true);
  const live = compatibilitySummary(fit, false);
  assert.equal(demo.estimate, `${fit.score}% compatibility estimate`);
  assert.equal(live.estimate, "Not enough shared answers");
  assert.deepEqual(live.worksWell, []);
  assert.deepEqual(live.worthDiscussing, []);
});

test("partial sharing shows only mutually shared alignments and differences", () => {
  const { seeker, host, listing } = setup();
  for (const question of essentials) {
    seeker.answers[question.id].share = [
      "tidiness",
      "guests",
      "smoke",
    ].includes(question.id);
    host.answers[question.id].share = question.id !== "smoke";
  }
  host.answers.guests.habit = "Often";
  const summary = compatibilitySummary(
    compatibility(seeker, host, listing),
    false,
  );
  assert.deepEqual(
    summary.worksWell.map((detail) => detail.label),
    ["Shared-space tidiness"],
  );
  assert.deepEqual(
    summary.worthDiscussing.map((detail) => detail.label),
    ["Overnight guests"],
  );
  assert.doesNotMatch(JSON.stringify(summary), /smok/i);
});

test("complete sharing makes all answered topics available for explanation", () => {
  const { seeker, host, listing } = setup();
  const fit = compatibility(seeker, host, listing);
  const summary = compatibilitySummary(fit, true);
  assert.equal(summary.worksWell.length, essentials.length);
  assert.deepEqual(summary.worthDiscussing, []);
  assert.equal(summary.estimate, "100% compatibility estimate");
});

test("a private dealbreaker produces generic copy and preserves eligible shared details", () => {
  const { seeker, host, listing } = setup();
  host.answers.smoke.habit = "Allowed";
  host.answers.smoke.share = false;
  seeker.answers.smoke.importance = "essential";
  const summary = compatibilitySummary(
    compatibility(seeker, host, listing),
    false,
  );
  assert.equal(summary.estimate, "Requirements don’t line up");
  assert.equal(summary.hasEstimate, false);
  assert.equal(summary.blocked, true);
  assert.equal(summary.worksWell.length, essentials.length - 1);
  assert.doesNotMatch(JSON.stringify(summary), /smok|allowed|non-negotiable/i);
});

test("today follows the date in India, not UTC", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  // 00:15 on 29 December in Pune is still 28 December in UTC.
  t.mock.timers.setTime(Date.parse("2026-12-28T18:45:00Z"));
  assert.equal(day(), "2026-12-29");
  assert.equal(day(3), "2027-01-01");
  t.mock.timers.setTime(Date.parse("2026-12-28T18:29:59Z"));
  assert.equal(day(), "2026-12-28");
});

test("a start date that has arrived is not shown as a past date", () => {
  assert.equal(startDay(day(-40), "Available now"), "Available now");
  assert.equal(startDay(day(), "Available now"), "Available now");
  assert.notEqual(startDay(day(1), "Available now"), "Available now");
  assert.equal(startDay("", "Available now"), "Flexible");
});
test("a room only fits a search in its own city, even when the area name is shared", () => {
  const { seeker, host, listing } = setup();
  const elsewhere = { ...listing, city: "Mumbai" };
  for (const fit of [
    compatibility(seeker, host, elsewhere),
    compatibility(host, seeker, elsewhere),
  ])
    assert.deepEqual(fit.conflicts, ["Locality is outside the search area"]);
});
