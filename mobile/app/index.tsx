import { Redirect } from "expo-router";

import { useAuth } from "@/src/auth";
import { Loader } from "@/src/ui";

export default function Index() {
  const { user } = useAuth();
  if (user === null) return <Loader />;
  return <Redirect href={user ? "/(tabs)" : "/auth"} />;
}
