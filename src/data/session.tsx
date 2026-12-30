import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import type { AccountStatus, Profile } from "../domain/model";
import { demo } from "./demo";
import {
  getSession,
  isDemo,
  live,
  onAccountUnavailable,
  supabase,
} from "./live";
import { visitDay } from "./visits";

export const api = isDemo ? demo : live;
export const errorText = (value: unknown) =>
  value instanceof Error ? value.message : "Something went wrong. Try again.";

type State = {
  profile: Profile | null;
  /** Set while the signed-in person is suspended or must accept the policies. */
  gate: AccountStatus | null;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  save: (value: Profile) => Promise<void>;
};
const Context = createContext<State | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [gate, setGate] = useState<AccountStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const countedDay = useRef("");
  const reload = useCallback(async () => {
    const request = ++revision.current;
    try {
      if (!isDemo && !supabase) {
        setProfile(null);
        return;
      }
      const active = isDemo ? await demo.auth() : await getSession();
      const account = active ? await api.account() : null;
      if (account) countedDay.current = visitDay(Date.now());
      const open = account?.status === "active" && account.accepted;
      const next = open ? await api.profile() : null;
      if (request !== revision.current) return;
      setGate(open ? null : account);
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
        setGate(null);
        setError("");
        setLoading(false);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        setTimeout(() => void reload(), 0);
      }
    });
    const unwatch = onAccountUnavailable(() => void reload());
    return () => {
      unwatch();
      clearTimeout(initial);
      subscription?.data.subscription.unsubscribe();
    };
  }, [reload]);
  // Reading the account status counts the visit on the server. A phone can keep
  // Flatly open for days, so returning to it on a new day reads it again. It
  // leaves the screen alone, because a reload could discard an unsaved form.
  const signedIn = !!profile;
  useEffect(() => {
    if (isDemo || !signedIn) return;
    const subscription = AppState.addEventListener("change", (state) => {
      const today = visitDay(Date.now());
      if (state !== "active" || countedDay.current === today) return;
      countedDay.current = today;
      api.account().catch(() => {
        // Not counted, for example while offline. Try on the next return.
        countedDay.current = "";
      });
    });
    return () => subscription.remove();
  }, [signedIn]);
  async function save(value: Profile) {
    const request = revision.current;
    await api.saveProfile(value);
    if (request === revision.current) setProfile(value);
  }
  return (
    <Context.Provider value={{ profile, gate, loading, error, reload, save }}>
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const state = useContext(Context);
  if (!state) throw Error("Session provider required.");
  return state;
}
