import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemo } from "../src/data/demo";
import { newListing, type Answers } from "../src/domain/model";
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
    localities: ["Baner"],
    answers,
  };
  await demo.saveProfile(profile);
  assert.deepEqual(await demo.candidates("discover"), []);
  await demo.saveListing({
    ...newListing(profile.id),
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
