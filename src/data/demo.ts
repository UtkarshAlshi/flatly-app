import AsyncStorage from "@react-native-async-storage/async-storage";
import { compatibility, evaluateCompatibility } from "../domain/matching";
import { essentials } from "../domain/questions";
import {
  day,
  newListing,
  newProfile,
  type AccountStatus,
  type Answers,
  type Candidate,
  type City,
  type Interest,
  type Listing,
  type Message,
  type Policies,
  type Profile,
} from "../domain/model";

type Stored = {
  active: boolean;
  profile: Profile;
  listing: Listing | null;
  actions: Record<string, string>;
  interests: Interest[];
  messages: Record<string, Message[]>;
  blocks: string[];
  reports: {
    person: string;
    listing: string | null;
    reason: string;
    notes: string;
  }[];
};
const key = "flatly-demo-v1";
const preset: Answers = Object.fromEntries(
  essentials.map((q) => [
    q.id,
    {
      habit: q.choices[0],
      wants: q.choices[0],
      importance: "flexible",
      share: true,
    },
  ]),
);
/** Every fictional room and person is in Pune. */
const pune: City = {
  name: "Pune",
  areas: [
    "Baner",
    "Aundh",
    "Wakad",
    "Hinjawadi",
    "Kothrud",
    "Viman Nagar",
    "Kharadi",
    "Koregaon Park",
  ],
};
const fixtures: Profile[] = [
  {
    ...newProfile("tara"),
    city: pune.name,
    name: "Tara",
    role: "host",
    about:
      "Slow Sundays, strong chai and a kitchen that gets reset after dinner.",
    answers: preset,
  },
  {
    ...newProfile("kabir"),
    city: pune.name,
    name: "Kabir",
    role: "host",
    about:
      "Quiet weekdays, a plant-filled living room and the occasional dinner with friends.",
    answers: {
      ...preset,
      guests: {
        habit: "Occasional with notice",
        wants: "Any",
        importance: "flexible",
        share: true,
      },
    },
  },
  {
    ...newProfile("mira"),
    city: pune.name,
    name: "Mira",
    localities: ["Baner", "Aundh", "Wakad", "Kothrud"],
    about: "Hybrid work, weekend hikes and always up for a shared grocery run.",
    answers: preset,
  },
  {
    ...newProfile("rohan"),
    city: pune.name,
    name: "Rohan",
    localities: ["Baner", "Aundh", "Wakad", "Kothrud"],
    about:
      "Early riser, makes a good filter coffee, happy to share kitchen basics.",
    answers: {
      ...preset,
      social: {
        habit: "Mix of both",
        wants: "Any",
        importance: "flexible",
        share: true,
      },
    },
  },
];
export const demoRoomAreas = ["Baner", "Aundh"];
const demoRooms = (): Listing[] => [
  {
    ...newListing("tara", pune.name),
    id: "baner-room",
    locality: demoRoomAreas[0],
    title: "A sunny room in Baner",
    rent: 14500,
    available: day(5),
    amenities: ["Wi-Fi", "Washing machine", "Lift"],
    about:
      "A furnished private room with a big window in a two-person flat. There’s a shared kitchen and a little balcony for morning chai.",
    rules: "Quiet after 10 pm. No overnight guests.",
    photos: ["baner"],
    status: "active",
  },
  {
    ...newListing("kabir", pune.name),
    id: "aundh-room",
    title: "A cosy corner in Aundh",
    locality: demoRoomAreas[1],
    rent: 16500,
    available: day(12),
    amenities: ["Wi-Fi", "Parking", "Washing machine"],
    about:
      "A private room in an easygoing flat with a bright shared living room.",
    rules: "Agree on shared purchases first.",
    photos: ["aundh"],
    status: "active",
  },
];
const initial = (): Stored => ({
  active: false,
  profile: newProfile("demo-user"),
  listing: null,
  actions: {},
  interests: [],
  messages: {},
  blocks: [],
  reports: [],
});
export function createDemo(
  storage: Pick<typeof AsyncStorage, "getItem" | "setItem">,
) {
  let queue = Promise.resolve();
  async function read(): Promise<Stored> {
    const value = await storage.getItem(key);
    if (!value) return initial();
    const stored = JSON.parse(value) as Stored;
    // Saved by a version that only knew Pune.
    stored.profile.city ??= pune.name;
    if (stored.listing) stored.listing.city ??= pune.name;
    return stored;
  }
  function change<T>(work: (s: Stored) => T): Promise<T> {
    const next = queue.then(async () => {
      const state = await read();
      const result = work(state);
      await storage.setItem(key, JSON.stringify(state));
      return result;
    });
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  function find(state: Stored) {
    const p = state.profile;
    if (!p.visible) return [];
    const rooms = p.role === "seeker" ? demoRooms() : [];
    return fixtures
      .filter(
        (other) => other.role !== p.role && !state.blocks.includes(other.id),
      )
      .flatMap((other) => {
        const listing =
          p.role === "host"
            ? state.listing
            : rooms.find((room) => room.owner === other.id);
        if (!listing || listing.status !== "active" || listing.expires < day())
          return [];
        const id = p.role === "host" ? other.id : listing.id;
        const { fit, housingExcluded } = evaluateCompatibility(
          p,
          other,
          listing,
        );
        const candidate: Candidate = {
          id,
          person: other.id,
          name: other.name,
          city: listing.city,
          locality: listing.locality,
          about: other.about,
          rent: p.role === "host" ? other.budget : listing.rent,
          room: listing.room,
          available: p.role === "host" ? other.moveFrom : listing.available,
          image: p.role === "host" ? "people" : listing.photos[0],
          listing: p.role === "seeker" ? listing : undefined,
          fit,
        };
        return [{ candidate, housingExcluded }];
      });
  }
  async function search(
    view: "discover" | "saved",
    offset = 0,
    places: string[] = [],
    room?: string,
  ) {
    const s = await read();
    const exclusions = {
      housing: 0,
      filters: 0,
      lifestyle: 0,
      passed: 0,
      contacted: 0,
    };
    const available = find(s);
    const results = available
      .filter(({ candidate, housingExcluded }) => {
        const { id, locality, room: roomType, person, fit } = candidate;
        const passesFilters =
          (!places.length || places.includes(locality)) &&
          (!room || roomType === room);
        if (view === "saved") return passesFilters && s.actions[id] === "save";
        if (housingExcluded) exclusions.housing++;
        else if (!passesFilters) exclusions.filters++;
        else if (fit.conflicts.length) exclusions.lifestyle++;
        else if (
          s.actions[id] === "interest" ||
          s.interests.some(
            (i) =>
              i.person === person && (!i.incoming || i.status !== "pending"),
          )
        )
          exclusions.contacted++;
        else if (s.actions[id] === "pass") exclusions.passed++;
        else return true;
        return false;
      })
      .map(({ candidate }) => candidate)
      .sort((a, b) => (b.fit.score ?? -1) - (a.fit.score ?? -1));
    return {
      items: results.slice(offset, offset + 20),
      exclusions,
      available: available.length,
    };
  }

  return {
    async auth() {
      return (await read()).active;
    },
    async account(): Promise<AccountStatus> {
      return { status: "active", policies: null, accepted: true };
    },
    async cities(): Promise<City[]> {
      return [pune];
    },
    async policies(): Promise<Policies | null> {
      return null;
    },
    async acceptPolicies(_version: string) {},
    signIn: () =>
      change((s) => {
        s.active = true;
      }),
    signOut: () =>
      change((s) => {
        s.active = false;
      }),
    deleteAccount: () =>
      change((s) => {
        Object.assign(s, initial());
      }),
    async profile() {
      return (await read()).profile;
    },
    saveProfile: (profile: Profile) =>
      change((s) => {
        s.profile = profile;
      }),
    async listing() {
      return (await read()).listing;
    },
    saveListing: (listing: Listing) =>
      change((s) => {
        s.listing = {
          ...listing,
          id: listing.id || "demo-room",
          owner: s.profile.id,
        };
        if (
          listing.status === "active" &&
          !s.interests.some((i) => i.id === "sample-incoming") &&
          !s.blocks.includes("mira")
        ) {
          const mira = fixtures.find((p) => p.id === "mira")!;
          if (!compatibility(s.profile, mira, s.listing).conflicts.length)
            s.interests.push({
              id: "sample-incoming",
              incoming: true,
              name: "Mira",
              title: listing.title,
              person: "mira",
              status: "pending",
            });
        }
      }),
    search,
    async candidates(
      view: "discover" | "saved",
      offset = 0,
      places: string[] = [],
      room?: string,
    ) {
      return (await search(view, offset, places, room)).items;
    },
    restorePassed: () =>
      change((s) => {
        for (const [id, action] of Object.entries(s.actions)) {
          if (action === "pass") delete s.actions[id];
        }
      }),
    async candidate(id: string) {
      return (
        find(await read()).find(({ candidate }) => candidate.id === id)
          ?.candidate ?? null
      );
    },
    act: (id: string, action: "save" | "pass" | "interest" | "unsave") =>
      change((s) => {
        const result = find(s).find(
          ({ candidate }) => candidate.id === id,
        )?.candidate;
        if (!result) throw Error("This profile is no longer available.");
        if (action === "interest") {
          if (result.fit.conflicts.length)
            throw Error("Housing needs or dealbreakers conflict.");
          if (
            s.interests.some(
              (i) => i.person === result.person && i.status === "accepted",
            )
          )
            return;
          const incoming = s.interests.find(
            (i) =>
              i.person === result.person &&
              i.incoming &&
              i.status === "pending",
          );
          if (incoming) {
            incoming.status = "accepted";
            incoming.conversation = incoming.id;
          } else if (!s.interests.some((i) => i.id === id)) {
            const accepted = s.profile.role === "seeker";
            s.interests.push({
              id,
              person: result.person,
              name: result.name,
              title: result.listing?.title ?? "Room search",
              incoming: false,
              status: accepted ? "accepted" : "pending",
              conversation: accepted ? id : undefined,
              unread: accepted,
            });
            if (accepted)
              s.messages[id] = [
                {
                  id: "welcome",
                  mine: false,
                  body: "Hi! Happy to talk through the flat and see if it suits us both.",
                  at: new Date().toISOString(),
                },
              ];
          }
        }
        if (action === "unsave") {
          if (s.actions[id] === "save") delete s.actions[id];
        } else s.actions[id] = action;
      }),
    async interests() {
      const s = await read();
      return s.interests
        .filter((i) => !s.blocks.includes(i.person))
        .map((i) => {
          const last = s.messages[i.conversation ?? ""]?.at(-1);
          return {
            ...i,
            candidate: find(s).find(
              ({ candidate }) => candidate.person === i.person,
            )?.candidate.id,
            preview: last?.body,
            lastAt: last?.at,
          };
        });
    },
    decide: (id: string, accept: boolean) =>
      change((s) => {
        const item = s.interests.find(
          (i) =>
            i.id === id &&
            i.incoming &&
            i.status === "pending" &&
            !s.blocks.includes(i.person),
        );
        if (!item) throw Error("This request is unavailable.");
        const candidate = find(s).find(
          ({ candidate }) => candidate.person === item.person,
        )?.candidate;
        if (accept && (!candidate || candidate.fit.conflicts.length))
          throw Error("This request no longer meets the room requirements.");
        item.status = accept ? "accepted" : "declined";
        if (accept) item.conversation = id;
      }),
    messages: (id: string, before?: string) =>
      change((s) => {
        if (
          !s.interests.some(
            (i) => i.conversation === id && !s.blocks.includes(i.person),
          )
        )
          throw Error("Conversation unavailable.");
        const history = (s.messages[id] ?? []).map((m) => ({
          ...m,
          cursor: m.at + "|" + m.id,
        }));
        if (!before) {
          const request = s.interests.find((i) => i.conversation === id);
          if (request) request.unread = false;
        }
        return history.filter((m) => !before || m.cursor < before).slice(-30);
      }),
    send: (id: string, body: string) =>
      change((s) => {
        if (
          !s.interests.some(
            (i) => i.conversation === id && !s.blocks.includes(i.person),
          )
        )
          throw Error("Conversation unavailable.");
        const content = body.trim();
        if (!content || content.length > 2000)
          throw Error("Enter a message of 1–2,000 characters.");
        (s.messages[id] ??= []).push({
          id: String(Date.now()) + "-" + String(s.messages[id]?.length ?? 0),
          mine: true,
          body: content,
          at: new Date().toISOString(),
        });
      }),
    block: (person: string) =>
      change((s) => {
        if (!s.blocks.includes(person)) s.blocks.push(person);
      }),
    report: (
      person: string,
      listing: string | null,
      reason: string,
      notes: string,
    ) =>
      change((s) => {
        s.reports.push({ person, listing, reason, notes });
      }),
  };
}
export const demo = createDemo(AsyncStorage);
