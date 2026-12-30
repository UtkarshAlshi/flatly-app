import { useCallback } from "react";
import { useRouter } from "expo-router";
import { RefreshControl, View } from "react-native";
import { isDemo } from "../../../src/data/live";
import { api, useSession } from "../../../src/data/session";
import {
  Button,
  Card,
  Chip,
  Copy,
  Header,
  Icon,
  Notice,
  Page,
  styles,
} from "../../../src/ui/kit";
import type { Interest } from "../../../src/domain/model";
import { useAction, useLoad } from "../../../src/ui/remote";
export default function Matches() {
  const router = useRouter();
  const action = useAction();
  const { reconnected } = action;
  const load = useLoad(
    useCallback(async () => {
      const next = await api.interests();
      reconnected();
      return next;
    }, [reconnected]),
    8000,
  );
  const { profile } = useSession();
  // For the room's owner, the candidate is the person rather than a room.
  const ownRoom = (i: Interest) =>
    i.candidate ? i.candidate === i.person : profile?.role === "host";
  return (
    <Page
      tab
      refresh={
        <RefreshControl
          refreshing={load.busy}
          onRefresh={() => void load.refresh()}
        />
      }
      footer={!!action.error && <Notice error body={action.error} />}
    >
      <Header
        title="Your matches"
        subtitle={
          isDemo
            ? "Demo · simulated requests and conversations."
            : "Interest requests and conversations in one place."
        }
      />
      {!!load.error && (
        <>
          <Notice error body={load.error} />
          <Button
            title="Refresh"
            tone="outline"
            onPress={() => void load.refresh()}
          />
        </>
      )}
      {load.busy && !load.value && <Notice body="Loading connections…" />}
      {load.value?.length === 0 && (
        <Card>
          <Icon name="message-circle" size={30} />
          <Copy kind="sub">No connections yet</Copy>
          <Copy>
            Send interest in Discover. You can chat once you both agree.
          </Copy>
          <Button
            title="Go to Discover"
            tone="lime"
            onPress={() => router.push("/discover")}
          />
        </Card>
      )}
      {load.value?.map((i) => (
        <Card key={i.id}>
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            <Copy kind="sub" style={{ maxWidth: "100%" }}>
              {i.name}
            </Copy>
            <Chip
              label={
                i.status === "accepted"
                  ? "Connected"
                  : i.status === "declined"
                    ? "Declined"
                    : i.incoming
                      ? "New request"
                      : "Sent"
              }
            />
          </View>
          <Copy>
            {(ownRoom(i) ? "Your room · " : "Their room · ") + i.title}
          </Copy>
          {!isDemo && !i.incoming && i.status === "pending" && (
            <Copy kind="small">
              You’ll be connected if they’re interested too and you both meet
              each other’s requirements.
            </Copy>
          )}
          {!!i.preview && (
            <Copy numberOfLines={2} kind={i.unread ? "label" : "small"}>
              {i.unread ? "Unread · " : ""}
              {i.preview}
            </Copy>
          )}
          {!!i.candidate && i.status === "pending" && (
            <Button
              title="Review compatibility"
              tone="outline"
              onPress={() =>
                router.push({
                  pathname: "/candidate/[id]",
                  params: { id: i.candidate! },
                })
              }
            />
          )}
          {!!i.conversation && (
            <Button
              title="Open chat"
              tone="lime"
              icon="message-circle"
              onPress={() =>
                router.push({
                  pathname: "/chat/[id]",
                  params: {
                    id: i.conversation!,
                    name: i.name,
                    person: i.person,
                  },
                })
              }
            />
          )}
          {i.incoming && i.status === "pending" && (
            <>
              <Button
                title="Accept"
                tone="lime"
                busy={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    await api.decide(i.id, true);
                    await load.refresh();
                  })
                }
              />
              <Button
                title="Decline"
                tone="outline"
                disabled={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    await api.decide(i.id, false);
                    await load.refresh();
                  })
                }
              />
            </>
          )}
          <Button
            title="Report or block"
            tone="plain"
            onPress={() =>
              router.push({ pathname: "/safety", params: { person: i.person } })
            }
          />
        </Card>
      ))}
    </Page>
  );
}
