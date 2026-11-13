import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Profile } from "../domain/model";
import { demo } from "./demo";
import { getSession, isDemo, live, supabase } from "./live";

export const api = isDemo ? demo : live;
export const errorText = (value: unknown) =>
  value instanceof Error ? value.message : "Something went wrong. Try again.";

type State = {
  profile: Profile | null;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  save: (value: Profile) => Promise<void>;
};
const Context = createContext<State | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      if (!isDemo && !supabase) {
        setProfile(null);
        return;
      }
      const active = isDemo ? await demo.auth() : await getSession();
      setProfile(active ? await api.profile() : null);
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => void reload(), 0);
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED"
      )
        setTimeout(() => void reload(), 0);
    });
    return () => {
      clearTimeout(initial);
      subscription?.data.subscription.unsubscribe();
    };
  }, [reload]);
  async function save(value: Profile) {
    await api.saveProfile(value);
    setProfile(value);
  }
  return (
    <Context.Provider value={{ profile, loading, error, reload, save }}>
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const state = useContext(Context);
  if (!state) throw Error("Session provider required.");
  return state;
}
