import { day, type Fit, type Profile, type Listing } from "./model";
import { questions } from "./questions";

const weights = { flexible: 1, important: 2, essential: 4 };

function housingConflicts(viewer: Profile, other: Profile, listing: Listing) {
  const seeker = viewer.role === "seeker" ? viewer : other;
  const conflicts: string[] = [];
  if (
    viewer.role === other.role ||
    listing.status !== "active" ||
    listing.expires < day()
  )
    conflicts.push("Room is unavailable");
  if (
    seeker.city !== listing.city ||
    !seeker.localities.includes(listing.locality)
  )
    conflicts.push("Locality is outside the search area");
  if (listing.rent > seeker.budget) conflicts.push("Rent is over budget");
  if (listing.deposit > seeker.deposit)
    conflicts.push("Deposit is over budget");
  if (listing.room !== seeker.room || listing.occupancy > seeker.occupancy)
    conflicts.push("Room or occupancy requirements differ");
  if (listing.available > seeker.moveUntil)
    conflicts.push("Move-in dates don’t overlap");
  if (seeker.furnishing !== "Any" && seeker.furnishing !== listing.furnishing)
    conflicts.push("Furnishing needs differ");
  if (!seeker.amenities.every((item) => listing.amenities.includes(item)))
    conflicts.push("Required amenities are missing");

  return conflicts;
}

export function evaluateCompatibility(
  viewer: Profile,
  other: Profile,
  listing: Listing,
) {
  const conflicts = housingConflicts(viewer, other, listing);
  const housingExcluded = conflicts.length > 0;
  let earned = 0;
  let possible = 0;
  let covered = 0;
  const details: Fit["details"] = [];
  for (const { id, label, category, essential } of questions) {
    const a = viewer.answers[id];
    const b = other.answers[id];
    if (!a || !b) {
      if (
        [a, b].some(
          (answer) =>
            answer?.importance === "essential" && answer.wants !== "Any",
        )
      )
        conflicts.push("A non-negotiable could not be checked");
      continue;
    }
    if (essential) covered += 1;
    const matchesA = a.wants === "Any" || a.wants === b.habit;
    const matchesB = b.wants === "Any" || b.wants === a.habit;
    const weightA = weights[a.importance];
    const weightB = weights[b.importance];
    const points = Number(matchesA) * weightA + Number(matchesB) * weightB;
    const weight = weightA + weightB;
    earned += points;
    possible += weight;
    if (
      (!matchesA && a.importance === "essential") ||
      (!matchesB && b.importance === "essential")
    ) {
      conflicts.push(
        a.share && b.share
          ? label + " is non-negotiable"
          : "A private non-negotiable differs",
      );
    }
    if (a.share && b.share) {
      details.push({
        category,
        label,
        score: Math.round((100 * points) / weight),
        mine: a.habit + " · prefers " + a.wants,
        theirs: b.habit + " · prefers " + b.wants,
        question:
          "What arrangement works for both of you around " +
          label.toLowerCase() +
          "?",
      });
    }
  }
  return {
    housingExcluded,
    fit: {
      score:
        covered >= 3 && conflicts.length === 0
          ? Math.round((100 * earned) / possible)
          : null,
      coverage: covered,
      conflicts: [...new Set(conflicts)],
      details,
    },
  };
}

export function compatibility(
  viewer: Profile,
  other: Profile,
  listing: Listing,
  blocked = false,
): Fit {
  return blocked
    ? {
        score: null,
        coverage: 0,
        conflicts: ["Connection unavailable"],
        details: [],
      }
    : evaluateCompatibility(viewer, other, listing).fit;
}
