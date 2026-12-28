import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { errorText } from "../data/session";
/** Loads on focus. With `pollMs`, also updates quietly while focused. */
export function useLoad<T>(load: () => Promise<T>, pollMs?: number) {
  const [value, setValue] = useState<T>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);
  const refreshing = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    refreshing.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await load();
      if (request === version.current) setValue(next);
    } catch (e) {
      if (request === version.current) setError(errorText(e));
    } finally {
      if (request === version.current) {
        refreshing.current = false;
        setBusy(false);
      }
    }
  }, [load]);
  // No spinner, and a failure keeps what is already on screen.
  const poll = useCallback(async () => {
    if (refreshing.current || AppState.currentState === "background") return;
    const request = ++version.current;
    try {
      const next = await load();
      if (request !== version.current) return;
      setValue(next);
      setError("");
    } catch {
      // The next poll or a manual refresh tries again.
    }
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = pollMs && setInterval(() => void poll(), pollMs);
      return () => {
        if (timer) clearInterval(timer);
        version.current++;
        refreshing.current = false;
      };
    }, [refresh, poll, pollMs]),
  );
  return { value, busy, error, refresh };
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
