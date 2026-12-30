/** The date in India, which is the day the server counts a visit under. */
export const visitDay = (now: number) =>
  new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);
