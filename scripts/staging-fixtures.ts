import { newProfile, type Profile } from "../src/domain/model";
import { essentials } from "../src/domain/questions";

export function fixtureProfile(
  name: string,
  role: Profile["role"],
  budget = 20000,
): Profile {
  return {
    ...newProfile(),
    name,
    role,
    budget,
    adult: true,
    complete: true,
    city: "Pune",
    localities: ["Baner"],
    answers: Object.fromEntries(
      essentials.map((q) => [
        q.id,
        {
          habit: q.choices[0],
          wants: q.choices[0],
          importance: "flexible",
          share: q.id !== "smoke",
        },
      ]),
    ),
  };
}
