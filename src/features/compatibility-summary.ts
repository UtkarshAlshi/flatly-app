import type { Fit } from "../domain/model";

const bands = {
  aligned: "Broad alignment on shared answers",
  mixed: "Mixed alignment on shared answers",
  different: "Different expectations on shared answers",
};

/** Build the candidate explanation only from comparisons both people shared. */
export function compatibilitySummary(fit: Fit, demo: boolean) {
  const blocked = fit.conflicts.length > 0;
  const score = blocked || !demo ? null : fit.score;
  const band = !blocked && fit.band ? bands[fit.band] : null;

  return {
    blocked,
    estimate: blocked
      ? "Requirements don’t line up"
      : (band ??
        (score === null
          ? demo
            ? "Not enough answers for an estimate"
            : "Not enough shared answers"
          : `${score}% compatibility estimate`)),
    hasEstimate: score !== null || band !== null,
    worksWell: fit.details.filter((detail) => detail.score === 100),
    worthDiscussing: fit.details.filter((detail) => detail.score < 100),
  };
}
