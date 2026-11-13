import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { isDemo } from "../data/live";
import { api, useSession } from "../data/session";
import {
  amenities,
  furnishing,
  isDay,
  localities,
  type Answer,
  type Profile,
} from "../domain/model";
import {
  categories,
  essentials,
  questions,
  type Question,
} from "../domain/questions";
import {
  Button,
  Card,
  Choices,
  Copy,
  Field,
  Header,
  Icon,
  Notice,
  Page,
  c,
} from "../ui/kit";
import { useAction } from "../ui/remote";

export const toggle = (values: string[], value: string) =>
  values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
export const integer = (value: string) => Number(value.replace(/[^0-9]/g, ""));
const defaults: Answer = {
  habit: "",
  wants: "Any",
  importance: "flexible",
  share: false,
};
function Preference({
  question,
  value = defaults,
  onChange,
  compact = false,
}: {
  question: Question;
  value?: Answer;
  onChange: (value: Answer) => void;
  compact?: boolean;
}) {
  return (
    <Card>
      <Copy kind="label">{question.label}</Copy>
      <Choices
        values={question.choices}
        current={value.habit}
        onSelect={(habit) => onChange({ ...value, habit })}
      />
      {!compact && (
        <>
          <Copy kind="small">I prefer my flatmate to choose</Copy>
          <Choices
            values={["Any", ...question.choices]}
            current={value.wants}
            onSelect={(wants) => onChange({ ...value, wants })}
          />
          <Copy kind="small">Importance</Copy>
          <Choices
            values={["Flexible", "Important", "Non-negotiable"]}
            current={
              value.importance === "essential"
                ? "Non-negotiable"
                : value.importance === "important"
                  ? "Important"
                  : "Flexible"
            }
            onSelect={(option) =>
              onChange({
                ...value,
                importance:
                  option === "Non-negotiable"
                    ? "essential"
                    : option === "Important"
                      ? "important"
                      : "flexible",
              })
            }
          />
        </>
      )}
      <Choices
        values={["Private", "Share in comparisons"]}
        current={value.share ? "Share in comparisons" : "Private"}
        onSelect={(option) =>
          onChange({ ...value, share: option !== "Private" })
        }
      />
    </Card>
  );
}
const titles = [
  "Let’s find your fit.",
  "Where feels like home?",
  "Room to make it yours.",
  "What’s your living vibe?",
  "What matters most?",
];
const subtitles = [
  "Pick the housing situation that fits you today.",
  "Start with a few Pune neighbourhoods.",
  "A few practical details make discovery more useful.",
  "Tell us what you actually do at home.",
  "Set expectations for the things you care about.",
];
export function ProfileForm({
  initial,
  mode,
}: {
  initial: Profile;
  mode: "onboarding" | "housing" | "preferences";
}) {
  const router = useRouter();
  const { save } = useSession();
  const [value, set] = useState(initial);
  const [step, go] = useState(() => {
    if (mode !== "onboarding" || !initial.adult || !initial.name.trim())
      return 0;
    if (!initial.localities.length) return 1;
    return essentials.every((question) => initial.answers[question.id]?.habit)
      ? 4
      : 2;
  });
  const [category, setCategory] = useState(categories[0]);
  const [validation, setValidation] = useState("");
  const action = useAction();
  const onboarding = mode === "onboarding";
  function patch<K extends keyof Profile>(key: K, next: Profile[K]) {
    set((p) => ({ ...p, [key]: next }));
    setValidation("");
  }
  function answer(question: Question, next: Answer) {
    patch("answers", { ...value.answers, [question.id]: next });
  }
  function validate(index: number) {
    if (index === 0 && (!value.adult || !value.name.trim()))
      return "Enter a display name and confirm you’re 18 or over.";
    if (
      index === 1 &&
      (!value.localities.length ||
        value.budget < 1000 ||
        value.budget > 1000000 ||
        value.deposit > 5000000)
    )
      return "Choose a locality and enter a monthly budget between ₹1,000 and ₹10,00,000.";
    if (
      index === 2 &&
      (!isDay(value.moveFrom) ||
        !isDay(value.moveUntil) ||
        value.moveUntil < value.moveFrom ||
        value.occupancy < 1 ||
        value.occupancy > 12 ||
        value.stay < 1 ||
        value.stay > 60)
    )
      return "Check both dates, occupancy (1–12) and stay (1–60 months).";
    if (
      index === 3 &&
      essentials.some((question) => !value.answers[question.id]?.habit)
    )
      return "Choose a habit for each topic before continuing.";
    return "";
  }
  function next() {
    const invalid = onboarding
      ? validate(step)
      : mode === "housing"
        ? [0, 1, 2].map(validate).find(Boolean)
        : "";
    if (invalid) {
      setValidation(invalid);
      return;
    }
    void action.run(async () => {
      const finishing = !onboarding || step === 4;
      const answers = Object.fromEntries(
        Object.entries(value.answers).filter(([, a]) => a.habit),
      );
      await save({
        ...value,
        name: value.name.trim(),
        answers,
        complete: finishing ? true : initial.complete,
      });
      if (!finishing) go(step + 1);
      else if (!onboarding) router.back();
      else router.replace(value.role === "host" ? "/listing" : "/discover");
    });
  }
  const housing = mode === "housing";
  const preference = mode === "preferences";
  return (
    <Page
      key={step}
      footer={
        <>
          <Copy
            kind="small"
            accessibilityLiveRegion="polite"
            style={
              validation || action.error
                ? { color: c.danger }
                : { display: "none" }
            }
          >
            {validation || action.error}
          </Copy>
          <Button
            title={
              onboarding
                ? step === 4
                  ? "Finish setup"
                  : "Continue"
                : "Save changes"
            }
            tone="lime"
            icon="arrow-right"
            busy={action.busy}
            onPress={next}
          />
          {onboarding && step > 0 && (
            <Button
              title="Previous step"
              tone="plain"
              onPress={() => {
                go(step - 1);
                setValidation("");
              }}
            />
          )}
        </>
      }
    >
      <Header
        back={!onboarding}
        title={
          onboarding
            ? titles[step]
            : housing
              ? "Housing profile"
              : "Living preferences"
        }
        subtitle={
          onboarding
            ? subtitles[step]
            : preference
              ? "Choose which answers may be shown in a comparison. Private answers still inform matching."
              : undefined
        }
      />
      {onboarding && (
        <View style={{ gap: 8 }}>
          <Copy kind="small">
            Step {step + 1} of 5{isDemo ? " · Demo" : ""}
          </Copy>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 5, now: step + 1 }}
            style={{ height: 6, borderRadius: 8, backgroundColor: c.line }}
          >
            <View
              style={{
                width: ((step + 1) * 20 + "%") as `${number}%`,
                height: 6,
                borderRadius: 8,
                backgroundColor: c.sage,
              }}
            />
          </View>
        </View>
      )}
      {(housing || (onboarding && step === 0)) && (
        <>
          <Field
            label="Display name"
            maxLength={40}
            value={value.name}
            onChangeText={(name) => patch("name", name)}
            placeholder="First name or nickname"
          />
          <Card
            style={
              value.role === "seeker"
                ? { borderColor: c.ink, backgroundColor: c.soft }
                : undefined
            }
          >
            <Icon name="search" />
            <Copy kind="sub">I’m looking for a room</Copy>
            <Copy>Join an existing shared flat.</Copy>
            <Button
              title={value.role === "seeker" ? "Selected" : "Choose this"}
              tone={value.role === "seeker" ? "lime" : "outline"}
              onPress={() => patch("role", "seeker")}
            />
          </Card>
          <Card
            style={
              value.role === "host"
                ? { borderColor: c.ink, backgroundColor: c.soft }
                : undefined
            }
          >
            <Icon name="key" />
            <Copy kind="sub">I have a room</Copy>
            <Copy>Find someone to fill a vacancy.</Copy>
            <Button
              title={value.role === "host" ? "Selected" : "Choose this"}
              tone={value.role === "host" ? "lime" : "outline"}
              onPress={() => patch("role", "host")}
            />
          </Card>
          <Choices
            values={["I’m 18 or over"]}
            current={value.adult ? "I’m 18 or over" : ""}
            onSelect={() => patch("adult", !value.adult)}
          />
          {onboarding && (
            <Button
              title="Sign out"
              tone="plain"
              onPress={() =>
                void action.run(async () => {
                  await api.signOut();
                  router.replace("/");
                })
              }
            />
          )}
        </>
      )}
      {(housing || (onboarding && step === 1)) && (
        <>
          <Copy kind="label">Pune localities</Copy>
          <Choices
            values={localities}
            current={value.localities}
            onSelect={(option) =>
              patch("localities", toggle(value.localities, option))
            }
          />
          <Field
            label="Maximum monthly budget (₹)"
            keyboardType="number-pad"
            value={String(value.budget || "")}
            onChangeText={(text) => patch("budget", integer(text))}
          />
          <Field
            label="Maximum deposit (₹)"
            keyboardType="number-pad"
            value={String(value.deposit || "")}
            onChangeText={(text) => patch("deposit", integer(text))}
          />
        </>
      )}
      {(housing || (onboarding && step === 2)) && (
        <>
          <Copy kind="label">Room type</Copy>
          <Choices
            values={["Private", "Shared"]}
            current={value.room === "private" ? "Private" : "Shared"}
            onSelect={(option) =>
              patch("room", option === "Private" ? "private" : "shared")
            }
          />
          <Field
            label="Earliest move-in (YYYY-MM-DD)"
            value={value.moveFrom}
            maxLength={10}
            onChangeText={(text) => patch("moveFrom", text)}
          />
          <Field
            label="Latest move-in (YYYY-MM-DD)"
            value={value.moveUntil}
            maxLength={10}
            onChangeText={(text) => patch("moveUntil", text)}
          />
          <Copy kind="label">Furnishing</Copy>
          <Choices
            values={furnishing}
            current={value.furnishing}
            onSelect={(option) => patch("furnishing", option)}
          />
          <Field
            label="Maximum household occupancy"
            keyboardType="number-pad"
            value={String(value.occupancy || "")}
            onChangeText={(text) => patch("occupancy", integer(text))}
          />
          <Field
            label="Expected stay (months)"
            keyboardType="number-pad"
            value={String(value.stay || "")}
            onChangeText={(text) => patch("stay", integer(text))}
          />
          <Copy kind="label">Required amenities</Copy>
          <Choices
            values={amenities}
            current={value.amenities}
            onSelect={(option) =>
              patch("amenities", toggle(value.amenities, option))
            }
          />
          {housing && (
            <Field
              label="About you (visible to eligible people)"
              multiline
              value={value.about}
              maxLength={350}
              onChangeText={(text) => patch("about", text)}
            />
          )}
        </>
      )}
      {onboarding && step === 3 && (
        <>
          <Notice body="Answers are private by default. Choose Share in comparisons to let eligible people see a habit you both shared." />
          {essentials.map((q) => (
            <Preference
              key={q.id}
              question={q}
              value={value.answers[q.id]}
              compact
              onChange={(next) => answer(q, next)}
            />
          ))}
        </>
      )}
      {onboarding && step === 4 && (
        <>
          {essentials
            .filter((q) => ["smoke", "guests"].includes(q.id))
            .map((q) => (
              <Preference
                key={q.id}
                question={q}
                value={value.answers[q.id]}
                onChange={(next) => answer(q, next)}
              />
            ))}
          <Field
            label="A little about you (optional, visible to eligible people)"
            multiline
            maxLength={350}
            value={value.about}
            onChangeText={(text) => patch("about", text)}
          />
        </>
      )}
      {preference && (
        <>
          <Choices
            values={categories}
            current={category}
            onSelect={setCategory}
          />
          {questions
            .filter((q) => q.category === category)
            .map((q) => (
              <Preference
                key={q.id}
                question={q}
                value={value.answers[q.id]}
                onChange={(next) => answer(q, next)}
              />
            ))}
        </>
      )}
    </Page>
  );
}
