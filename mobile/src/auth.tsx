import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { api, loadToken, setAuthToken, setUnauthorizedHandler, TOKEN_KEY, User } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { Loader } from "@/src/ui";
import { storage } from "@/src/utils/storage";

type AuthState = {
  user: User | null | false; // null = checking, false = signed out
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | false>(null);

  const logout = useCallback(async () => {
    setAuthToken(null);
    await storage.secureRemove(TOKEN_KEY);
    queryClient.clear();
    setUser(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void logout());
    (async () => {
      const t = await loadToken();
      if (!t) return setUser(false);
      try {
        setUser(await api<User>("/auth/me"));
      } catch {
        setUser(false);
      }
    })();
  }, [logout]);

  const finish = async (res: { token: string; user: User }) => {
    setAuthToken(res.token);
    await storage.secureSet(TOKEN_KEY, res.token);
    queryClient.clear();
    setUser(res.user);
  };

  const refresh = async () => {
    try {
      setUser(await api<User>("/auth/me"));
    } catch {}
  };

  const login = async (email: string, password: string) =>
    finish(await api("/auth/login", { method: "POST", body: { email: email.trim(), password } }));
  const register = async (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean) =>
    finish(await api("/auth/register", { method: "POST", body: { name, email: email.trim(), password, dob, gender, pledge_accepted: pledge } }));

  return <AuthContext.Provider value={{ user, login, register, logout, refresh }}>{user === null ? <Loader /> : children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
