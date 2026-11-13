import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";
import { api } from "../../../src/data/session";
import { formatDay, money } from "../../../src/domain/model";
import { CandidatePhoto } from "../../../src/features/discovery";
import {
  Button,
  Card,
  Chip,
  Copy,
  Header,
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
  return (
    <Page
      footer={
        <>
          {!!action.error && <Notice error body={action.error} />}
          <Button
            title="Interested"
            tone="lime"
            disabled={!!item.fit.conflicts.length}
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
        subtitle={item.locality + " · Pune"}
      />
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <CandidatePhoto item={item} />
      </Card>
      <Card>
        <Copy kind="sub">
          {listing ? "About the room" : "About " + item.name}
        </Copy>
        <Copy>{listing?.about ?? item.about}</Copy>
        {listing && (
          <>
            <Copy kind="label">
              {money(listing.rent)} per month · {money(listing.deposit)} deposit
            </Copy>
            <Copy>
              {listing.furnishing} · {listing.occupancy} occupants · From{" "}
              {formatDay(listing.available)}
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
      <Header
        title="The vibe check"
        subtitle="Compatibility reflects stated preferences. Make your own assessment before sharing details or committing."
      />
      {!!item.fit.conflicts.length && (
        <Notice
          error
          title="Dealbreakers"
          body={item.fit.conflicts.join("\n")}
        />
      )}
      {item.fit.score === null && !item.fit.conflicts.length && (
        <Notice body="There aren’t enough shared questionnaire answers for a reliable score." />
      )}
      {[true, false].map((aligned) => {
        const details = item.fit.details.filter(
          (x) => (x.score === 100) === aligned,
        );
        return (
          details.length > 0 && (
            <View key={String(aligned)} style={{ gap: 10 }}>
              <Copy kind="sub">
                {aligned ? "What works well" : "Worth discussing"}
              </Copy>
              {details.map((d) => (
                <Card key={d.label}>
                  <View style={styles.row}>
                    <Copy kind="label" style={{ flex: 1 }}>
                      {d.label}
                    </Copy>
                    <Chip label={d.category} />
                  </View>
                  <Copy kind="small">You · {d.mine}</Copy>
                  <Copy kind="small">
                    {item.name} · {d.theirs}
                  </Copy>
                  {!aligned && (
                    <Copy style={{ color: c.ink }}>{d.question}</Copy>
                  )}
                </Card>
              ))}
            </View>
          )
        );
      })}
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
