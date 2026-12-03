import { useQuery } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import dayjs from "dayjs";
import "dayjs/locale/ar";

import { api, Category, Game, Region } from "@/src/api";
import { useAuth } from "@/src/auth";


export const RIYADH = { lat: 24.7136, lng: 46.6753 };

export function useGames() {
  return useQuery({ queryKey: ["games", isEn() ? "en" : "ar"], queryFn: () => api<Game[]>("/games"), staleTime: Infinity });
}

export function useCategories() {
  return useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/store/categories"), staleTime: 60000 });
}

export function useRegions() {
  return useQuery({ queryKey: ["regions"], queryFn: () => api<Region[]>("/regions"), staleTime: Infinity });
}

export function useUnread() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["unread"],
    queryFn: () => api<{ count: number; pending_requests: number }>("/notifications/unread-count"),
    refetchInterval: 15000,
    enabled: !!user,
  });
}

export function formatWhen(iso: string) {
  return dayjs(iso).format("dddd D MMMM • h:mm A");
}

export function formatAgo(iso: string) {
  const d = dayjs(iso);
  const mins = dayjs().diff(d, "minute");
  if (mins < 1) return "الآن";
  if (mins < 60) return `قبل ${mins} د`;
  if (mins < 1440) return `قبل ${Math.floor(mins / 60)} س`;
  return d.format("D MMMM");
}
