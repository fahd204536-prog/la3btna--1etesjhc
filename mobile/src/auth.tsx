import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { api, loadToken, setAuthToken, setUnauthorizedHandler, TOKEN_KEY, User } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { Loader } from "@/src/ui";
import { storage } from "@/src/utils/storage";

export type OtpChallenge = { otp_required: true; purpose: "signup" | "login"; email: string; resend_in: number };
const DEVICE_KEY = "leabatna_device_token";

type AuthState = {
  user: User | null | false; // null = checking, false = signed out
  login: (email: string, password: string) => Promise<OtpChallenge | null>;
  register: (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean) => Promise<OtpChallenge | null>;
  verifyOtp: (email: string, purpose: "signup" | "login", code: string, remember: boolean) => Promise<void>;
  setUser: (u: User) => void;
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

  const finish = async (res: { token: string; user: User; device_token?: string }) => {
    if (res.device_token) await storage.secureSet(DEVICE_KEY, res.device_token);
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

  // Either a session (token) or an email-code challenge (OTP step)
  const handle = async (res: any): Promise<OtpChallenge | null> => {
    if (res.otp_required) return res as OtpChallenge;
    await finish(res);
    return null;
  };
  const login = async (email: string, password: string) => {
    const device_token = (await storage.secureGet<string | null>(DEVICE_KEY, null)) || undefined;
    return handle(await api("/auth/login", { method: "POST", body: { email: email.trim(), password, device_token } }));
  };
  const register = async (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean) =>
    handle(await api("/auth/register", { method: "POST", body: { name, email: email.trim(), password, dob, gender, pledge_accepted: pledge } }));
  const verifyOtp = async (email: string, purpose: "signup" | "login", code: string, remember: boolean) =>
    finish(await api("/auth/otp/verify", { method: "POST", body: { email, purpose, code, remember_device: remember } }));

  return <AuthContext.Provider value={{ user, login, register, verifyOtp, setUser, logout, refresh }}>{user === null ? <Loader /> : children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
