import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemo } from "../src/data/demo";
import { day, newListing, type Answers } from "../src/domain/model";
import { essentials } from "../src/domain/questions";

function fixture() {
  const data = new Map<string, string>();
  const storage = {
    async getItem(key: string) {
      return data.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
  const answers: Answers = Object.fromEntries(
    essentials.map((question) => [
      question.id,
      {
        habit: question.choices[0],
        wants: "Any",
        importance: "flexible",
        share: true,
      },
    ]),
  );
  return { storage, answers, demo: createDemo(storage) };
}

test("room seeker can save, connect, chat, report and block", async () => {
  const { demo, storage, answers } = fixture();
  assert.equal(await demo.auth(), false);
  await demo.signIn();
  await demo.saveProfile({
    ...(await demo.profile()),
    name: "Test seeker",
    adult: true,
    complete: true,
    city: "Pune",
    localities: ["Baner", "Aundh"],
    answers,
  });
  const results = await demo.candidates("discover", 0, ["Baner"]);
  assert.equal(results.length, 1);
  const [room] = results;
  assert.ok(room.fit.score);
  await demo.act(room.id, "save");
  assert.equal((await createDemo(storage).candidates("saved"))[0].id, room.id);
  await demo.act(room.id, "interest");
  const [match] = await demo.interests();
  assert.equal(match.status, "accepted");
  assert.equal(match.unread, true);
  assert.ok(match.conversation);
  await demo.messages(match.conversation);
  assert.equal((await demo.interests())[0].unread, false);
  await demo.send(match.conversation, "Can we discuss the cleaning rota?");
  assert.equal((await demo.messages(match.conversation)).at(-1)?.mine, true);
  await demo.report(room.person, room.id, "Misleading listing", "Test only");
  await demo.block(room.person);
  assert.deepEqual(await demo.interests(), []);
  await assert.rejects(demo.messages(match.conversation), /unavailable/);
  await demo.deleteAccount();
  assert.equal(await demo.auth(), false);
  assert.equal((await demo.profile()).name, "");
});

test("host can publish, accept a request, edit and pause their room", async () => {
  const { demo, answers } = fixture();
  await demo.signIn();
  const profile = {
    ...(await demo.profile()),
    role: "host" as const,
    name: "Test host",
    adult: true,
    complete: true,
    city: "Pune",
    localities: ["Baner"],
    answers,
  };
  await demo.saveProfile(profile);
  assert.deepEqual(await demo.candidates("discover"), []);
  await demo.saveListing({
    ...newListing(profile.id, "Pune"),
    locality: "Baner",
    title: "Demo room",
    status: "active",
  });
  assert.equal((await demo.candidates("discover")).length, 2);
  const [request] = await demo.interests();
  assert.equal(request.incoming, true);
  assert.equal(request.status, "pending");
  await demo.decide(request.id, true);
  assert.equal((await demo.interests())[0].status, "accepted");
  const listing = await demo.listing();
  assert.ok(listing);
  await demo.saveListing({
    ...listing,
    title: "Updated room",
    status: "paused",
  });
  assert.equal((await demo.listing())?.title, "Updated room");
  assert.deepEqual(await demo.candidates("discover"), []);
});

test("an ordinary seeker profile finds both fictional rooms after reload", async () => {
  const { demo, storage, answers } = fixture();
  await demo.signIn();
  await demo.saveProfile({
    ...(await demo.profile()),
    adult: true,
    complete: true,
    name: "Room seeker",
    city: "Pune",
    localities: ["Baner", "Aundh"],
    answers,
  });
  const result = await createDemo(storage).search("discover");
  assert.deepEqual(result.items.map((room) => room.locality).sort(), [
    "Aundh",
    "Baner",
  ]);
  assert.deepEqual(result.exclusions, {
    housing: 0,
    filters: 0,
    lifestyle: 0,
    passed: 0,
    contacted: 0,
  });
});

test("demo search distinguishes housing requirements, active filters and private dealbreakers", async () => {
  const { demo, answers } = fixture();
  const profile = {
    ...(await demo.profile()),
    adult: true,
    complete: true,
    name: "Room seeker",
    city: "Pune",
    localities: ["Baner", "Aundh"],
    answers,
  };
  for (const patch of [
    { localities: ["Kharadi"] },
    { budget: 14000 },
    { moveUntil: day(4) },
    { room: "shared" as const },
  ]) {
    await demo.saveProfile({ ...profile, ...patch });
    const result = await demo.search("discover");
    assert.equal(result.items.length, 0);
    assert.equal(result.exclusions.housing, 2);
    assert.equal(result.exclusions.lifestyle, 0);
  }
  await demo.saveProfile(profile);
  const filtered = await demo.search("discover", 0, ["Wakad"]);
  assert.deepEqual(filtered.items, []);
  assert.equal(filtered.exclusions.filters, 2);
  await demo.saveProfile({
    ...profile,
    answers: {
      ...answers,
      guests: {
        ...answers.guests,
        wants: "Often",
        importance: "essential",
        share: false,
      },
    },
  });
  const conflict = await demo.search("discover");
  assert.deepEqual(conflict.items, []);
  assert.equal(conflict.exclusions.lifestyle, 2);
  assert.equal(conflict.exclusions.housing, 0);
  assert.doesNotMatch(JSON.stringify(conflict), /Often|guests|non-negotiable/i);
  await assert.rejects(demo.act("baner-room", "interest"), /dealbreakers/);
});

test("restoring passes preserves matches, messages, saved rooms and blocks", async () => {
  const { demo, storage, answers } = fixture();
  const profile = {
    ...(await demo.profile()),
    adult: true,
    complete: true,
    name: "Room seeker",
    city: "Pune",
    localities: ["Baner", "Aundh"],
    answers,
  };
  await demo.signIn();
  await demo.saveProfile(profile);
  await demo.act("baner-room", "pass");
  await demo.act("aundh-room", "save");
  const passed = await createDemo(storage).search("discover", 0, ["Baner"]);
  assert.deepEqual(passed.items, []);
  assert.equal(passed.exclusions.passed, 1);
  await demo.restorePassed();
  assert.equal((await demo.search("discover")).items.length, 2);
  assert.equal((await demo.candidates("saved"))[0].id, "aundh-room");
  await demo.act("baner-room", "interest");
  await demo.send("baner-room", "Let’s talk about chores.");
  await demo.act("aundh-room", "pass");
  await demo.block("kabir");
  await demo.restorePassed();
  const after = await demo.search("discover");
  assert.deepEqual(after.items, []);
  assert.equal(after.exclusions.contacted, 1);
  assert.equal(
    (await demo.messages("baner-room")).at(-1)?.body,
    "Let’s talk about chores.",
  );
  assert.deepEqual(await demo.profile(), profile);
});

test("unavailable demo inventory is distinct from exclusions", async () => {
  const { demo } = fixture();
  await demo.block("tara");
  await demo.block("kabir");
  const result = await demo.search("discover");
  assert.equal(result.available, 0);
  assert.deepEqual(result.items, []);
  assert.ok(Object.values(result.exclusions).every((count) => count === 0));
});

test("a demo saved before cities existed still finds its rooms", async () => {
  const { demo, storage, answers } = fixture();
  await demo.saveProfile({
    ...(await demo.profile()),
    city: "Pune",
    localities: ["Baner", "Aundh"],
    answers,
  });
  const saved = JSON.parse((await storage.getItem("flatly-demo-v1"))!);
  delete saved.profile.city;
  await storage.setItem("flatly-demo-v1", JSON.stringify(saved));
  const reopened = createDemo(storage);
  assert.equal((await reopened.profile()).city, "Pune");
  assert.equal((await reopened.candidates("discover")).length, 2);
});
