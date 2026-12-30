import { useCallback, useState } from "react";
import { BackHandler, Keyboard, Platform, Pressable, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { demoRoomAreas } from "../data/demo";
import { isDemo } from "../data/live";
import { useSession } from "../data/session";
import {
  amenities,
  day,
  furnishing,
  isDay,
  type Answer,
  type Profile,
} from "../domain/model";
import {
  categories,
  essentials,
  questions,
  type Question,
} from "../domain/questions";
import { LocationFields, useCities } from "./location";
import {
  Button,
  Card,
  Choices,
  Copy,
  Field,
  Header,
  Icon,
  IconButton,
  Notice,
  Page,
  c,
  styles,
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
  showTitle = true,
}: {
  question: Question;
  value?: Answer;
  onChange: (value: Answer) => void;
  compact?: boolean;
  showTitle?: boolean;
}) {
  const [sharing, setSharing] = useState(false);
  const sharingLabel = value.share ? "Shared in comparisons" : "Private";
  const sharingChoices = sharing && (
    <Choices
      values={["Private", "Share in comparisons"]}
      current={value.share ? "Share in comparisons" : "Private"}
      onSelect={(option) => onChange({ ...value, share: option !== "Private" })}
    />
  );
  if (compact) {
    return (
      <View style={{ gap: 4 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={question.label + " sharing · " + sharingLabel}
          accessibilityState={{ expanded: sharing }}
          onPress={() => setSharing(!sharing)}
          style={[styles.row, { minHeight: 48 }]}
        >
          <Copy kind="label" style={{ flex: 1 }}>
            {question.label}
          </Copy>
          <Icon name={value.share ? "eye" : "lock"} size={16} />
        </Pressable>
        <Choices
          values={question.choices}
          current={value.habit}
          onSelect={(habit) => onChange({ ...value, habit })}
        />
        {sharingChoices}
      </View>
    );
  }
  return (
    <Card>
      {showTitle && <Copy kind="sub">{question.label}</Copy>}
      <Copy kind="label">My habit</Copy>
      <Choices
        values={question.choices}
        current={value.habit}
        onSelect={(habit) => onChange({ ...value, habit })}
      />
      <Copy kind="label">What I expect from a flatmate</Copy>
      <Choices
        values={["Any", ...question.choices]}
        current={value.wants}
        onSelect={(wants) => onChange({ ...value, wants })}
      />
      <Copy kind="small">How important is that expectation?</Copy>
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
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: sharing }}
        onPress={() => setSharing(!sharing)}
        style={[styles.row, { minHeight: 48 }]}
      >
        <Copy kind="small" style={{ flex: 1 }}>
          Sharing · {sharingLabel}
        </Copy>
        <Icon name={sharing ? "chevron-up" : "chevron-down"} size={16} />
      </Pressable>
      {sharingChoices}
    </Card>
  );
}
/** One choice for the main topics. Each topic can still be changed alone. */
function MainTopics({
  sharing,
  onShare,
  onMatch,
}: {
  sharing: string;
  onShare: (share: boolean) => void;
  onMatch?: () => void;
}) {
  return (
    <Card>
      <Copy kind="sub">Share your main answers?</Copy>
      <Copy kind="small">
        People who also share can then see your habits and what you expect on
        these topics. You both need to share to get a match estimate. You can
        change this later in Living preferences.
      </Copy>
      <Choices
        values={["Share", "Keep private"]}
        current={sharing}
        onSelect={(option) => onShare(option === "Share")}
      />
      {onMatch && (
        <Button
          title="Expect the same as my habits"
          tone="outline"
          onPress={onMatch}
        />
      )}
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
  undefined,
  undefined,
  undefined,
  "Choose your usual habit for each topic. Tap the lock or eye to change sharing for one topic.",
  "Optional. A match estimate needs expectations on at least four topics from both of you.",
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
  const location = useCities(value.city);
  const [step, go] = useState(() => {
    if (mode !== "onboarding" || !initial.adult || !initial.name.trim())
      return 0;
    if (!initial.localities.length) return 1;
    return essentials.every((question) => initial.answers[question.id]?.habit)
      ? 4
      : 2;
  });
  const [category, setCategory] = useState(categories[0]);
  const [openQuestion, setOpenQuestion] = useState<string>();
  const [validation, setValidation] = useState("");
  const action = useAction();
  const onboarding = mode === "onboarding";
  // The goal decides which screens a person gets, so setup never assumes it.
  // The first step cannot be saved without confirming age.
  const [goalChosen, setGoalChosen] = useState(!onboarding || initial.adult);
  // Setup asks everyone to choose. Nothing is shared before they do.
  const [shareChosen, setShareChosen] = useState(
    () =>
      !onboarding ||
      essentials.every((question) => initial.answers[question.id]?.habit),
  );
  const mainAnswers = essentials.flatMap(
    (question) => value.answers[question.id] ?? [],
  );
  const sharing =
    !shareChosen || !mainAnswers.length
      ? ""
      : mainAnswers.every((a) => a.share)
        ? "Share"
        : mainAnswers.some((a) => a.share)
          ? ""
          : "Keep private";
  // Only topics that are shared and have an expectation count for estimates.
  const expectations = mainAnswers.filter(
    (a) => a.share && a.wants !== "Any",
  ).length;
  const estimateHint =
    onboarding &&
    step === 4 &&
    expectations < 4 &&
    mainAnswers.filter((a) => a.share).length >= 4;
  const previous = useCallback(() => {
    Keyboard.dismiss();
    go((current) => Math.max(0, current - 1));
    setValidation("");
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !onboarding || step === 0) return;
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (Keyboard.isVisible()) {
            Keyboard.dismiss();
            return true;
          }
          if (!action.busy) previous();
          return true;
        },
      );
      return () => subscription.remove();
    }, [onboarding, step, previous, action.busy]),
  );
  function patch<K extends keyof Profile>(key: K, next: Profile[K]) {
    set((p) => ({ ...p, [key]: next }));
    setValidation("");
  }
  function answer(question: Question, next: Answer) {
    patch("answers", { ...value.answers, [question.id]: next });
  }
  function updateMain(change: (answer: Answer) => Answer) {
    set((p) => {
      const answers = { ...p.answers };
      for (const { id } of essentials) {
        const current = answers[id] ?? (onboarding ? defaults : undefined);
        if (current) answers[id] = change(current);
      }
      return { ...p, answers };
    });
    setValidation("");
  }
  function shareMain(share: boolean) {
    setShareChosen(true);
    updateMain((a) => ({ ...a, share }));
  }
  // Keeps any expectation that was already set.
  const matchHabits = () =>
    updateMain((a) =>
      a.habit && a.wants === "Any" ? { ...a, wants: a.habit } : a,
    );
  function validate(index: number) {
    if (index === 0 && (!value.adult || !value.name.trim()))
      return "Enter a display name and confirm you’re 18 or over.";
    if (index === 0 && !goalChosen)
      return "Choose whether you’re looking for a room or have one.";
    if (index === 1) {
      if (!location.city) return "Choose your city.";
      if (!value.localities.length) return "Choose at least one area.";
      if (value.budget < 1000 || value.budget > 1000000)
        return "Enter a monthly budget between ₹1,000 and ₹10,00,000.";
      if (value.deposit > 5000000)
        return "Enter a deposit limit of ₹50,00,000 or less.";
    }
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
    if (index === 3 && !shareChosen)
      return "Choose whether to share your main answers.";
    return "";
  }
  function incompleteAnswer() {
    // An expectation or sharing choice without a habit would be dropped on
    // save. Ask for the habit instead of silently discarding the input.
    const question = questions.find((q) => {
      const a = value.answers[q.id];
      return (
        a &&
        !a.habit &&
        (a.wants !== "Any" || a.importance !== "flexible" || a.share)
      );
    });
    return question
      ? "Choose your own habit for “" +
          question.label +
          "” or reset its expectation before saving."
      : "";
  }
  function next() {
    const invalid =
      (onboarding
        ? validate(step)
        : mode === "housing"
          ? [0, 1, 2].map(validate).find(Boolean)
          : "") || incompleteAnswer();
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
        city: location.city,
        answers,
        complete: finishing ? true : initial.complete,
      });
      Keyboard.dismiss();
      if (!finishing) go(step + 1);
      else if (!onboarding) router.back();
      else router.replace(value.role === "host" ? "/listing" : "/discover");
    });
  }
  const housing = mode === "housing";
  const preference = mode === "preferences";
  const footerError = validation || action.error;
  return (
    <Page
      key={step}
      compact={onboarding}
      footer={
        <>
          {!!footerError && (
            <Copy
              kind="small"
              accessibilityLiveRegion="polite"
              style={{ color: c.danger }}
            >
              {footerError}
            </Copy>
          )}
          {estimateHint && (
            <Copy kind="small">
              {`Expectations set: ${expectations} of the 4 needed for match estimates. You can add them later in Living preferences.`}
            </Copy>
          )}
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
        </>
      }
    >
      {onboarding && (
        <View style={{ gap: 6 }}>
          <View style={styles.row}>
            <Copy kind="small" style={{ flex: 1 }}>
              Step {step + 1} of 5{isDemo ? " · Demo" : ""}
            </Copy>
            {step > 0 && (
              <IconButton
                label="Previous step"
                name="arrow-left"
                onPress={previous}
                disabled={action.busy}
              />
            )}
          </View>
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
              ? "Choose which answers others can see. We never show private answers, but your non-negotiables still decide who you can connect with."
              : undefined
        }
      />
      {(housing || (onboarding && step === 0)) && (
        <>
          {housing && <Copy kind="sub">About you</Copy>}
          <Field
            label={onboarding ? "Display name (required)" : "Display name"}
            maxLength={40}
            value={value.name}
            onChangeText={(name) => patch("name", name)}
            placeholder="First name or nickname"
          />
          {housing && <Copy kind="sub">Housing goal</Copy>}
          {onboarding ? (
            <>
              <Copy kind="label">Housing goal (required)</Copy>
              <Choices
                values={["I’m looking for a room", "I have a room"]}
                current={
                  !goalChosen
                    ? ""
                    : value.role === "seeker"
                      ? "I’m looking for a room"
                      : "I have a room"
                }
                onSelect={(option) => {
                  setGoalChosen(true);
                  patch("role", option === "I have a room" ? "host" : "seeker");
                }}
              />
            </>
          ) : (
            <>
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
            </>
          )}
          <Choices
            values={["I’m 18 or over"]}
            current={value.adult ? "I’m 18 or over" : ""}
            onSelect={() => patch("adult", !value.adult)}
          />
          {onboarding && (
            <Button
              title="Sign out or delete account"
              tone="plain"
              onPress={() => router.push("/settings")}
            />
          )}
        </>
      )}
      {(housing || (onboarding && step === 1)) && (
        <>
          {housing && <Copy kind="sub">Location and budget</Copy>}
          {isDemo && value.role === "seeker" && (
            <Notice
              body={`Demo rooms are in ${demoRoomAreas.join(" and ")}.`}
            />
          )}
          <LocationFields
            source={location}
            selected={value.localities}
            hint={onboarding ? " (choose at least one)" : ""}
            onCity={(city) => {
              set((p) => ({ ...p, city, localities: [] }));
              setValidation("");
            }}
            onArea={(area) =>
              patch("localities", toggle(value.localities, area))
            }
          />
          {isDemo && value.role === "seeker" && (
            <Button
              title="Search Baner and Aundh"
              tone="outline"
              onPress={() => patch("localities", [...demoRoomAreas])}
            />
          )}
          <Field
            label="Maximum monthly budget (₹)"
            keyboardType="number-pad"
            value={String(value.budget || "")}
            onChangeText={(text) => patch("budget", integer(text))}
          />
          <Field
            label={
              onboarding
                ? "Maximum deposit (₹, 0 for none)"
                : "Maximum deposit (₹)"
            }
            keyboardType="number-pad"
            value={String(value.deposit || "")}
            onChangeText={(text) => patch("deposit", integer(text))}
          />
        </>
      )}
      {(housing || (onboarding && step === 2)) && (
        <>
          {housing && <Copy kind="sub">Room and move-in</Copy>}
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
          {isDemo && value.role === "seeker" && (
            <Button
              title="Search the next 45 days"
              tone="outline"
              onPress={() => {
                set((p) => ({ ...p, moveFrom: day(), moveUntil: day(45) }));
                setValidation("");
              }}
            />
          )}
          {onboarding && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: openQuestion === "room-options" }}
              onPress={() =>
                setOpenQuestion(
                  openQuestion === "room-options" ? undefined : "room-options",
                )
              }
              style={[styles.row, { minHeight: 48 }]}
            >
              <Copy kind="label" style={{ flexShrink: 1 }}>
                More room requirements
              </Copy>
              <Icon
                name={
                  openQuestion === "room-options"
                    ? "chevron-up"
                    : "chevron-down"
                }
              />
            </Pressable>
          )}
          {(housing || openQuestion === "room-options") && (
            <>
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
            </>
          )}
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
          <Card>
            <Copy kind="small">
              Answers stay private unless you share them.
            </Copy>
            {essentials.map((q) => (
              <Preference
                key={q.id}
                question={q}
                value={value.answers[q.id]}
                compact
                onChange={(next) => answer(q, next)}
              />
            ))}
          </Card>
          <MainTopics sharing={sharing} onShare={shareMain} />
        </>
      )}
      {onboarding && step === 4 && (
        <>
          <Button
            title="Expect the same as my habits"
            tone="outline"
            onPress={matchHabits}
          />
          {essentials.map((q) => {
            const expanded = openQuestion === q.id;
            const wants = value.answers[q.id]?.wants ?? "Any";
            return (
              <View key={q.id} style={{ gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setOpenQuestion(expanded ? undefined : q.id)}
                  style={[styles.row, { minHeight: 48 }]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Copy kind="label">{q.label}</Copy>
                    <Copy kind="small">
                      {wants === "Any"
                        ? "No expectation set"
                        : "I expect · " + wants}
                    </Copy>
                  </View>
                  <Icon name={expanded ? "chevron-up" : "chevron-down"} />
                </Pressable>
                {expanded && (
                  <Preference
                    question={q}
                    value={value.answers[q.id]}
                    showTitle={false}
                    onChange={(next) => answer(q, next)}
                  />
                )}
              </View>
            );
          })}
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
          {mainAnswers.length > 0 && (
            <MainTopics
              sharing={sharing}
              onShare={shareMain}
              onMatch={matchHabits}
            />
          )}
          <Choices
            values={categories}
            current={category}
            onSelect={(next) => {
              setCategory(next);
              setOpenQuestion(undefined);
            }}
          />
          {questions
            .filter((q) => q.category === category)
            .map((q) => {
              const expanded = openQuestion === q.id;
              const current = value.answers[q.id];
              return (
                <View key={q.id} style={{ gap: 8 }}>
                  <Card
                    style={{
                      padding: 0,
                      borderColor: expanded ? c.sage : c.line,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded }}
                      onPress={() =>
                        setOpenQuestion(expanded ? undefined : q.id)
                      }
                      style={[styles.row, { minHeight: 56, padding: 12 }]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Copy kind="label">{q.label}</Copy>
                        <Copy kind="small">
                          {current?.habit
                            ? "My habit · " + current.habit
                            : "Add an answer"}
                        </Copy>
                      </View>
                      <Icon
                        name={expanded ? "chevron-up" : "chevron-down"}
                        size={16}
                      />
                    </Pressable>
                  </Card>
                  {expanded && (
                    <Preference
                      question={q}
                      showTitle={false}
                      value={current}
                      onChange={(next) => answer(q, next)}
                    />
                  )}
                </View>
              );
            })}
        </>
      )}
    </Page>
  );
}
