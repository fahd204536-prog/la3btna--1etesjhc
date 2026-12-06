import * as Linking from "expo-linking";
import { getLang } from "@/src/i18n";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { listenPushTaps, registerPush, unregisterPush } from "@/src/push";
import { api, loadToken, setAuthToken, setUnauthorizedHandler, TOKEN_KEY, User } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { Loader } from "@/src/ui";
import { storage } from "@/src/utils/storage";

export type OtpChallenge = { otp_required: true; purpose: "signup" | "login"; email: string; resend_in: number };
const DEVICE_KEY = "leabatna_device_token";
export const REF_KEY = "leabatna_ref";
// remember an invite code from a ?ref=CODE link (web URL or deep link) for the signup form
const keepRef = (url: string | null) => {
  const ref = url ? Linking.parse(url).queryParams?.ref : null;
  if (typeof ref === "string" && /^[A-Za-z0-9]{3,20}$/.test(ref)) storage.setItem(REF_KEY, ref.toUpperCase());
};

type AuthState = {
  user: User | null | false; // null = checking, false = signed out
  login: (email: string, password: string) => Promise<OtpChallenge | null>;
  register: (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean, ref_code?: string) => Promise<OtpChallenge | null>;
  verifyOtp: (email: string, purpose: "signup" | "login", code: string, remember: boolean) => Promise<void>;
  setUser: (u: User) => void;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  replaceToken: (token: string) => Promise<void>; // after a password change the server issues a new session token
};

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | false>(null);

  const logout = useCallback(async () => {
    await unregisterPush(); // while the token is still valid
    setAuthToken(null);
    await storage.secureRemove(TOKEN_KEY);
    queryClient.clear();
    setUser(false);
  }, []);

  // Remote push: register this device for the signed-in user, and route push taps.
  const uid = user ? user.id : "";
  useEffect(() => {
    if (uid) registerPush();
  }, [uid]);
  useEffect(() => listenPushTaps(), []);

  useEffect(() => {
    Linking.getInitialURL().then(keepRef).catch(() => {});
    const sub = Linking.addEventListener("url", (e) => keepRef(e.url));
    return () => sub.remove();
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

  const replaceToken = async (token: string) => {
    setAuthToken(token);
    await storage.secureSet(TOKEN_KEY, token);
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
    const r = await handle(await api("/auth/login", { method: "POST", body: { email: email.trim(), password, device_token } }));
    storage.removeItem(REF_KEY); // existing account — drop any pending invite code
    return r;
  };
  const register = async (name: string, email: string, password: string, dob: string, gender: "male" | "female", pledge: boolean, ref_code?: string) =>
    handle(await api("/auth/register", { method: "POST", body: { name, email: email.trim(), password, dob, gender, pledge_accepted: pledge, ref_code: ref_code || null, lang: getLang() } }));
  const verifyOtp = async (email: string, purpose: "signup" | "login", code: string, remember: boolean) =>
    finish(await api("/auth/otp/verify", { method: "POST", body: { email, purpose, code, remember_device: remember } })).then(() => {
      if (purpose === "signup") storage.removeItem(REF_KEY);
    });

  return <AuthContext.Provider value={{ user, login, register, verifyOtp, setUser, logout, refresh, replaceToken }}>{user === null ? <Loader /> : children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
