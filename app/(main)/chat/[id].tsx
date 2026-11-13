import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, View } from "react-native";
import { isDemo } from "../../../src/data/live";
import { api } from "../../../src/data/session";
import { starters, type Message } from "../../../src/domain/model";
import {
  Button,
  Choices,
  Copy,
  Field,
  Header,
  IconButton,
  Notice,
  Page,
  c,
} from "../../../src/ui/kit";
import { useAction, useLoad } from "../../../src/ui/remote";
export default function Chat() {
  const { id, name, person } = useLocalSearchParams<{
    id: string;
    name: string;
    person: string;
  }>();
  const router = useRouter();
  const [draft, set] = useState("");
  const [older, setOlder] = useState<Message[]>([]);
  const [done, setDone] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const action = useAction();
  const fetchLatest = useCallback(async () => {
    try {
      const next = await api.messages(id);
      setUnavailable(false);
      return next;
    } catch (e) {
      setOlder([]);
      setUnavailable(true);
      throw e;
    }
  }, [id]);
  const load = useLoad(fetchLatest);
  const { refresh } = load;
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void refresh(), 8000);
      return () => clearInterval(timer);
    }, [refresh]),
  );
  const latest = load.value ?? [];
  const all = unavailable
    ? []
    : [...older.filter((x) => !latest.some((y) => y.id === x.id)), ...latest];
  return (
    <Page
      refresh={
        <RefreshControl
          refreshing={load.busy && !load.value}
          onRefresh={() => void load.refresh()}
        />
      }
      footer={
        <>
          <Field
            label="Message"
            value={draft}
            onChangeText={set}
            editable={!unavailable}
            maxLength={2000}
            multiline
            style={{ minHeight: 56, maxHeight: 120 }}
          />
          <Button
            title="Send message"
            tone="lime"
            icon="send"
            disabled={!draft.trim() || unavailable}
            busy={action.busy}
            onPress={() =>
              void action.run(async () => {
                await api.send(id, draft);
                set("");
                await load.refresh();
              })
            }
          />
        </>
      }
    >
      <Header
        back
        title={name || "Conversation"}
        subtitle={
          isDemo
            ? "Simulated conversation"
            : "Keep contact and payment information private."
        }
        right={
          !!person && (
            <IconButton
              name="flag"
              label="Report or block"
              onPress={() =>
                router.push({ pathname: "/safety", params: { person } })
              }
            />
          )
        }
      />
      {!!(load.error || action.error) && (
        <Notice error body={load.error || action.error} />
      )}
      {load.busy && !load.value && <Notice body="Loading messages…" />}
      {!unavailable && !all.length && !load.busy && (
        <>
          <Copy>Start with a question about sharing a home.</Copy>
          <Choices values={starters} current={draft} onSelect={set} />
        </>
      )}
      {!done && !unavailable && (latest.length === 30 || older.length > 0) && (
        <Button
          title="Load earlier messages"
          tone="outline"
          disabled={action.busy}
          onPress={() =>
            void action.run(async () => {
              const batch = await api.messages(id, all[0]?.cursor);
              setOlder([...batch, ...older]);
              setDone(batch.length < 30);
            })
          }
        />
      )}
      {all.map((message) => (
        <View
          key={message.id}
          style={{
            alignSelf: message.mine ? "flex-end" : "flex-start",
            maxWidth: "86%",
            backgroundColor: message.mine ? c.lime : c.white,
            padding: 12,
            borderRadius: 18,
            gap: 3,
          }}
        >
          <Copy style={{ color: c.ink }}>{message.body}</Copy>
          <Copy kind="small">
            {new Date(message.at).toLocaleTimeString("en-IN", {
              hour: "numeric",
              minute: "2-digit",
            })}
          </Copy>
        </View>
      ))}
    </Page>
  );
}
