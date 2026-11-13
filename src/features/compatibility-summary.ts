import type { Fit } from "../domain/model";

/** Build the candidate explanation only from comparisons both people shared. */
export function compatibilitySummary(fit: Fit, demo: boolean) {
  const blocked = fit.conflicts.length > 0;
  const score = blocked ? null : fit.score;

  return {
    blocked,
    estimate: blocked
      ? "Requirements don’t line up"
      : score === null
        ? "Not enough answers for an estimate"
        : demo
          ? `${score}% compatibility estimate`
          : "Compatibility estimate available",
    hasEstimate: score !== null,
    worksWell: fit.details.filter((detail) => detail.score === 100),
    worthDiscussing: fit.details.filter((detail) => detail.score < 100),
  };
}
