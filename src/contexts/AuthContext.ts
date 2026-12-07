import { createContext, useContext } from "react";
import type { User, Session } from "@supabase/supabase-js";

// Capture the recovery redirect before Supabase clears the hash and the route loads.
const initialAuthHash = new URLSearchParams(window.location.hash.slice(1));
export const openedFromRecoveryLink = window.location.pathname === "/reset-password"
  && initialAuthHash.get("type") === "recovery"
  && initialAuthHash.has("access_token")
  && initialAuthHash.has("refresh_token");

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);
