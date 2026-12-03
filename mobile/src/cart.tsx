import { createContext, ReactNode, useContext, useEffect, useState } from "react";

import { Product } from "@/src/api";
import { tr } from "@/src/i18n";
import { storage } from "@/src/utils/storage";

export type CartItem = {
  key: string;
  product_id: string;
  name: string;
  image: string;
  unit_price: number;
  size: string;
  qty: number;
  partner_name: string;
  stock: number;
};

type CartState = {
  items: CartItem[];
  count: number;
  total: number;
  add: (p: Product, size: string, qty: number) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
};

const KEY = "cart_v1";
const CartContext = createContext<CartState>(null as unknown as CartState);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    storage.getItem<string>(KEY, "[]").then((raw) => {
      try {
        setItems(JSON.parse(raw ?? "[]"));
      } catch {}
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) storage.setItem(KEY, JSON.stringify(items));
  }, [items, loaded]);

  const add = (p: Product, size: string, qty: number) =>
    setItems((prev) => {
      const key = `${p.id}:${size}`;
      const found = prev.find((i) => i.key === key);
      if (found) return prev.map((i) => (i.key === key ? { ...i, qty: Math.min(p.stock, i.qty + qty) } : i));
      return [...prev, { key, product_id: p.id, name: p.name, image: p.images[0] ?? "", unit_price: p.final_price, size, qty, partner_name: p.partner_name, stock: p.stock }];
    });
  const setQty = (key: string, qty: number) => setItems((prev) => prev.map((i) => (i.key === key ? { ...i, qty: Math.max(1, Math.min(i.stock, qty)) } : i)));
  const remove = (key: string) => setItems((prev) => prev.filter((i) => i.key !== key));
  const clear = () => setItems([]);

  const count = items.reduce((n, i) => n + i.qty, 0);
  const total = Math.round(items.reduce((n, i) => n + i.qty * i.unit_price, 0) * 100) / 100;
  return <CartContext.Provider value={{ items, count, total, add, setQty, remove, clear }}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);

export const BUSINESS_TYPES = ["متجر رياضي", "نادي", "ملعب", "أكاديمية", "مصنع", "مستثمر"];

export const VENUE_TYPES = ["ملعب", "نادي"];

export const ORDER_STATUS: Record<string, string> = {
  pending_payment: "بانتظار الدفع",
  new: "جديد",
  sent: "أرسله الشريك إلى لعبتنا",
  shortage: "نقص في الكمية",
  verified: "تم التحقق",
  shipped: "شُحن للمشتري",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};

export const AUDIENCE_LABEL: Record<string, string> = { men: "رجال", women: "نساء", open: "مفتوح" };
export const durationLabel = (v: number, unit: "days" | "months") => (unit === "days" ? `${v} يوم` : v === 1 ? "شهر" : `${v} أشهر`);

export const sar = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} ${tr("ر.س", "SAR")}`;
