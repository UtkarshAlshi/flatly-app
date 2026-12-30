export type Role = "seeker" | "host";
export type Room = "private" | "shared";
export type Importance = "flexible" | "important" | "essential";
export type Answer = {
  habit: string;
  wants: string;
  importance: Importance;
  share: boolean;
};
export type Answers = Record<string, Answer>;
/** A city people can choose, with the areas listed for it. */
export type City = { name: string; areas: string[] };
export const furnishing = ["Any", "Furnished", "Semi-furnished", "Unfurnished"];
export type Profile = {
  id: string;
  name: string;
  role: Role;
  /** Blank until chosen during setup. */
  city: string;
  localities: string[];
  budget: number;
  deposit: number;
  room: Room;
  moveFrom: string;
  moveUntil: string;
  furnishing: string;
  amenities: string[];
  occupancy: number;
  stay: number;
  about: string;
  answers: Answers;
  adult: boolean;
  complete: boolean;
  visible: boolean;
};
export type ListingStatus =
  "draft" | "active" | "paused" | "filled" | "expired";
export type Listing = {
  id: string;
  owner: string;
  title: string;
  city: string;
  locality: string;
  rent: number;
  deposit: number;
  room: Room;
  occupancy: number;
  furnishing: string;
  available: string;
  amenities: string[];
  about: string;
  rules: string;
  photos: string[];
  status: ListingStatus;
  expires: string;
};
export type Comparison = {
  category: string;
  score: number;
  label: string;
  mine?: string;
  theirs?: string;
  question: string;
};
export type Fit = {
  score: number | null;
  coverage: number;
  band?: "aligned" | "mixed" | "different" | null;
  conflicts: string[];
  details: Comparison[];
};
export type Candidate = {
  id: string;
  person: string;
  name: string;
  city: string;
  locality: string;
  about: string;
  rent: number;
  room: Room;
  available: string;
  image?: string;
  /** Every published photo. Only the detail view has them. */
  photos?: string[];
  listing?: Listing;
  fit: Fit;
};
export type Policies = {
  version: string;
  terms: string;
  privacy: string;
  rules: string;
  support: string;
};
export type AccountStatus = {
  status: "active" | "suspended" | "deleted";
  /** The report category behind a suspension. */
  reason?: string | null;
  policies: Policies | null;
  accepted: boolean;
};
export type Interest = {
  id: string;
  incoming: boolean;
  name: string;
  title: string;
  person: string;
  status: "pending" | "accepted" | "declined";
  conversation?: string;
  candidate?: string;
  preview?: string;
  unread?: boolean;
  lastAt?: string;
};
export type Message = {
  id: string;
  mine: boolean;
  body: string;
  at: string;
  cursor?: string;
};
// Flatly serves India, so "today" is the date in India (UTC+5:30, no DST).
const indiaOffset = 5.5 * 3_600_000;
export const day = (offset = 0) =>
  new Date(Date.now() + indiaOffset + offset * 86_400_000)
    .toISOString()
    .slice(0, 10);
export const isDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const money = (value: number) =>
  "₹" + new Intl.NumberFormat("en-IN").format(value);
export const formatDay = (value: string) =>
  isDay(value)
    ? new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(value))
    : "Flexible";
/** A start date that has arrived reads as `now` instead of a past date. */
export const startDay = (value: string, now: string) =>
  isDay(value) && value <= day() ? now : formatDay(value);
export const newProfile = (id = ""): Profile => ({
  id,
  name: "",
  role: "seeker",
  city: "",
  localities: [],
  budget: 20000,
  deposit: 80000,
  room: "private",
  moveFrom: day(),
  moveUntil: day(45),
  furnishing: "Any",
  amenities: [],
  occupancy: 4,
  stay: 6,
  about: "",
  answers: {},
  adult: false,
  complete: false,
  visible: true,
});
export const newListing = (owner: string, city = ""): Listing => ({
  id: "",
  owner,
  title: "",
  city,
  locality: "",
  rent: 15000,
  deposit: 40000,
  room: "private",
  occupancy: 2,
  furnishing: "Furnished",
  available: day(),
  amenities: [],
  about: "",
  rules: "",
  photos: [],
  status: "draft",
  expires: day(30),
});
export const amenities = [
  "Wi-Fi",
  "Parking",
  "Washing machine",
  "Lift",
  "Power backup",
  "Cook",
];
export const reportReasons = [
  "Harassment",
  "Suspected scam",
  "Misleading listing",
  "Inappropriate content",
  "Privacy concern",
  "Other",
];
export const starters = [
  "How do you split groceries?",
  "How do you handle chores?",
  "How do you feel about overnight guests?",
  "When are you planning to move?",
];
