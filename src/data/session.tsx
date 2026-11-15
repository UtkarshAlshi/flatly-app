import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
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
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const request = ++revision.current;
    try {
      if (!isDemo && !supabase) {
        setProfile(null);
        return;
      }
      const active = isDemo ? await demo.auth() : await getSession();
      const next = active ? await api.profile() : null;
      if (request !== revision.current) return;
      setProfile(next);
      setError("");
    } catch (e) {
      if (request !== revision.current) return;
      setProfile(null);
      setError(errorText(e));
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => void reload(), 0);
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        revision.current++;
        setProfile(null);
        setError("");
        setLoading(false);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        setTimeout(() => void reload(), 0);
      }
    });
    return () => {
      clearTimeout(initial);
      subscription?.data.subscription.unsubscribe();
    };
  }, [reload]);
  async function save(value: Profile) {
    const request = revision.current;
    await api.saveProfile(value);
    if (request === revision.current) setProfile(value);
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
