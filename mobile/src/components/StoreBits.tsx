import { View } from "react-native";

import { Product } from "@/src/api";
import { ProductCard } from "@/src/components/ProductCard";
import { useGames } from "@/src/hooks";
import { Chip, HScroll, IconName, L } from "@/src/ui";

export function ProductGrid({ items, testID }: { items: Product[]; testID: string }) {
  return (
    <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 12 }} testID={testID}>
      {items.map((p) => (
        <View key={p.id} style={{ width: "47.8%" }}>
          <ProductCard p={p} />
        </View>
      ))}
    </View>
  );
}

export function SportChips({ sport, onChange }: { sport: string; onChange: (k: string) => void }) {
  const { data: games } = useGames();
  return (
    <HScroll style={{ height: 56, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, alignItems: "center" }}>
      <Chip testID="store-sport-all" label="كل الرياضات" selected={!sport} onPress={() => onChange("")} />
      {(games ?? []).map((g) => (
        <Chip key={g.key} testID={`store-sport-${g.key}`} label={g.name} icon={g.icon as IconName} selected={sport === g.key} onPress={() => onChange(g.key)} />
      ))}
    </HScroll>
  );
}

