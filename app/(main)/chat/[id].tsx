import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { isDemo } from "../../../src/data/live";
import { api } from "../../../src/data/session";
import { starters, type Message } from "../../../src/domain/model";
import { conversationRevoked } from "../../../src/features/chat-state";
import {
  Button,
  Choices,
  Copy,
  Header,
  IconButton,
  Notice,
  Page,
  c,
  styles,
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
  const { reconnected } = action;
  const scroll = useRef<ScrollView>(null);
  const followLatest = useRef(true);
  const scrollToLatest = useCallback(() => {
    if (followLatest.current) scroll.current?.scrollToEnd({ animated: false });
  }, []);
  const fetchLatest = useCallback(async () => {
    try {
      const next = await api.messages(id);
      setUnavailable(false);
      reconnected();
      return next;
    } catch (e) {
      // A transient polling failure keeps loaded history and the composer.
      if (conversationRevoked(e)) {
        setOlder([]);
        setUnavailable(true);
      }
      throw e;
    }
  }, [id, reconnected]);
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
  const latestId = latest.at(-1)?.id;
  useEffect(() => {
    if (!latestId) return;
    const frame = requestAnimationFrame(scrollToLatest);
    return () => cancelAnimationFrame(frame);
  }, [latestId, scrollToLatest]);

  return (
    <Page
      compact
      scrollRef={scroll}
      scrollProps={{
        scrollEventThrottle: 16,
        onScroll: ({
          nativeEvent: { contentOffset, contentSize, layoutMeasurement },
        }) => {
          followLatest.current =
            contentSize.height - layoutMeasurement.height - contentOffset.y <
            64;
        },
        onContentSizeChange: scrollToLatest,
        onLayout: scrollToLatest,
        maintainVisibleContentPosition:
          Platform.OS === "web" ? undefined : { minIndexForVisible: 0 },
      }}
      refresh={
        <RefreshControl
          refreshing={load.busy && !load.value}
          onRefresh={() => void load.refresh()}
        />
      }
      footer={
        <>
          {!!(load.error || action.error) && (
            <Notice error body={load.error || action.error} />
          )}
          <View style={[styles.row, { alignItems: "flex-end" }]}>
            <TextInput
              accessibilityLabel="Message"
              placeholder="Message"
              placeholderTextColor={c.muted}
              value={draft}
              onChangeText={set}
              editable={!unavailable}
              maxLength={2000}
              multiline
              style={[
                styles.input,
                {
                  flex: 1,
                  minWidth: 0,
                  minHeight: 48,
                  maxHeight: 88,
                  paddingVertical: 8,
                },
              ]}
            />
            <IconButton
              label="Send message"
              tone="lime"
              name="send"
              disabled={!draft.trim() || unavailable}
              busy={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await api.send(id, draft);
                  set((current) => (current === draft ? "" : current));
                  followLatest.current = true;
                  await load.refresh();
                })
              }
            />
          </View>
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
              if (batch.length) followLatest.current = false;
              setOlder((current) => [...batch, ...current]);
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
