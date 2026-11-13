import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { errorText } from "../data/session";
export function useLoad<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    setBusy(true);
    setError("");
    try {
      const next = await load();
      if (request === version.current) setValue(next);
    } catch (e) {
      if (request === version.current) setError(errorText(e));
    } finally {
      if (request === version.current) setBusy(false);
    }
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        version.current++;
      };
    }, [refresh]),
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
