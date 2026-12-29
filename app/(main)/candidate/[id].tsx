import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";
import { isDemo } from "../../../src/data/live";
import { api } from "../../../src/data/session";
import { day, formatDay, money } from "../../../src/domain/model";
import { compatibilitySummary } from "../../../src/features/compatibility-summary";
import { CandidatePhoto } from "../../../src/features/discovery";
import {
  Button,
  Card,
  Chip,
  Copy,
  Header,
  Icon,
  Notice,
  Page,
  c,
  styles,
} from "../../../src/ui/kit";
import { useAction, useLoad } from "../../../src/ui/remote";
export default function Candidate() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const load = useLoad(useCallback(() => api.candidate(id), [id]));
  const action = useAction();
  const item = load.value;
  if (!item)
    return (
      <Page>
        <Header back title="Compatibility" />
        <Notice
          error={!!load.error}
          body={
            load.error ||
            (load.busy ? "Loading profile…" : "This result is unavailable.")
          }
        />
        {!!load.error && (
          <Button title="Retry" onPress={() => void load.refresh()} />
        )}
      </Page>
    );
  const listing = item.listing;
  const summary = compatibilitySummary(item.fit, isDemo);
  const sections = [
    { title: "What works well", details: summary.worksWell, discussion: false },
    {
      title: "Worth discussing",
      details: summary.worthDiscussing,
      discussion: true,
    },
  ];
  const hasSharedDetails = item.fit.details.length > 0;
  return (
    <Page
      compact
      footer={
        <>
          {!!action.error && <Notice error body={action.error} />}
          <Button
            title="Interested"
            tone="lime"
            disabled={summary.blocked}
            busy={action.busy}
            onPress={() =>
              void action.run(async () => {
                await api.act(id, "interest");
                router.replace("/matches");
              })
            }
          />
        </>
      }
    >
      <Header
        back
        title={listing?.title ?? item.name}
        subtitle={item.locality + " · " + item.city}
      />
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <CandidatePhoto item={item} showCompatibility={false} />
      </Card>
      {item.photos?.slice(1).map((uri, index) => (
        <Card key={index} style={{ padding: 0, overflow: "hidden" }}>
          <CandidatePhoto
            item={{ ...item, image: uri }}
            showCompatibility={false}
          />
        </Card>
      ))}
      <Card>
        <Copy kind="sub">
          {listing ? "About the room" : "About " + item.name}
        </Copy>
        <Copy>{(listing?.about ?? item.about) || "No description yet."}</Copy>
        {listing && (
          <>
            <Copy kind="label">
              {money(listing.rent)} per month · {money(listing.deposit)} deposit
            </Copy>
            <Copy>
              {listing.furnishing} · {listing.occupancy} occupants ·{" "}
              {listing.available <= day()
                ? "Available now"
                : "From " + formatDay(listing.available)}
            </Copy>
            <View style={styles.wrap}>
              {listing.amenities.map((a) => (
                <Chip key={a} label={a} />
              ))}
            </View>
            {!!listing.rules && (
              <>
                <Copy kind="label">House rules</Copy>
                <Copy>{listing.rules}</Copy>
              </>
            )}
          </>
        )}
      </Card>
      <View style={{ gap: 12 }}>
        <Header title="The vibe check" />
        <Card style={{ backgroundColor: c.soft, padding: 12, gap: 6 }}>
          <View style={[styles.wrap, { gap: 8 }]}>
            <Icon name={summary.blocked ? "info" : "bar-chart-2"} />
            <Copy kind="label" style={{ flexShrink: 1 }}>
              {summary.estimate}
            </Copy>
          </View>
          <Copy kind="small">
            {summary.blocked
              ? "This result doesn’t meet the requirements for a match."
              : summary.hasEstimate
                ? isDemo
                  ? "Estimated from questionnaire answers. Comparisons show answers you both shared."
                  : "Based on answers you both shared."
                : isDemo
                  ? "More answers from both people are needed."
                  : "You both need to share your answers and what you expect on at least four main topics. You can do this in Living preferences."}
          </Copy>
        </Card>
      </View>
      {hasSharedDetails ? (
        sections.map(({ title, details, discussion }) =>
          details.length > 0 ? (
            <View key={title} style={{ gap: 10 }}>
              <Copy kind="sub" accessibilityRole="header">
                {title}
              </Copy>
              {details.map((detail) => (
                <Card key={detail.label} style={{ padding: 12, gap: 6 }}>
                  <View style={styles.wrap}>
                    <Copy kind="label">{detail.label}</Copy>
                    <Chip label={detail.category} />
                  </View>
                  <Copy kind="small">You · {detail.mine}</Copy>
                  <Copy kind="small">
                    {item.name} · {detail.theirs}
                  </Copy>
                  {discussion && <Copy>{detail.question}</Copy>}
                </Card>
              ))}
            </View>
          ) : null,
        )
      ) : (
        <Card style={{ padding: 12, gap: 8 }}>
          <View style={[styles.wrap, { gap: 6 }]}>
            <Icon name="message-circle" size={18} />
            <Copy kind="label" style={{ flexShrink: 1 }}>
              No shared lifestyle details yet
            </Copy>
          </View>
          <Copy kind="small">
            A topic appears when you both choose to share your answer.
          </Copy>
          <Button
            title="Review my sharing choices"
            tone="outline"
            onPress={() => router.push("/preferences")}
          />
        </Card>
      )}
      <Button
        title="Report or block"
        tone="plain"
        icon="flag"
        onPress={() =>
          router.push({
            pathname: "/safety",
            params: { person: item.person, listing: listing?.id ?? "" },
          })
        }
      />
    </Page>
  );
}
