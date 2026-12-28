import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ConnectionError } from "../data/live-errors";
import { errorText } from "../data/session";
/** Loads on focus. With `pollMs`, also updates quietly while focused. */
export function useLoad<T>(load: () => Promise<T>, pollMs?: number) {
  const [value, setValue] = useState<T>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);
  // Results can arrive out of order. Only one asked for later may replace
  // what is on screen.
  const started = useRef(0);
  const shown = useRef(0);
  const show = useCallback((order: number, next: T) => {
    if (order < shown.current) return;
    shown.current = order;
    setValue(next);
  }, []);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    const order = ++started.current;
    setBusy(true);
    setError("");
    try {
      const next = await load();
      if (request === version.current) show(order, next);
    } catch (e) {
      if (request === version.current) setError(errorText(e));
    } finally {
      if (request === version.current) setBusy(false);
    }
  }, [load, show]);
  // No spinner, and a failure keeps what is already on screen.
  const poll = useCallback(async () => {
    // Runs beside a refresh, so one stuck request cannot stop the updates.
    const request = version.current;
    const order = ++started.current;
    try {
      const next = await load();
      if (request !== version.current) return;
      show(order, next);
      setError("");
    } catch {
      // The next poll or a manual refresh tries again.
    }
  }, [load, show]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = pollMs && setInterval(() => void poll(), pollMs);
      return () => {
        if (timer) clearInterval(timer);
        version.current++;
      };
    }, [refresh, poll, pollMs]),
  );
  return { value, busy, error, refresh };
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const offline = useRef(false);
  const lock = useRef(false);
  // Call when another request succeeds. Other failures stay until a retry.
  const reconnected = useCallback(() => {
    if (!offline.current) return;
    offline.current = false;
    setError("");
  }, []);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    offline.current = false;
    try {
      await work();
    } catch (e) {
      offline.current = e instanceof ConnectionError;
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, reconnected };
}
