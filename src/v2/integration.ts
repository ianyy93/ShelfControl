import { findAlias } from "./domain";
// Future authenticated host only. No Firebase initialization or migration here.
import { runTransaction, type DocumentReference } from "firebase/firestore";
import {
  id,
  normal,
  categoryFromLegacy,
  type Edit,
  type State,
  type Purchase,
} from "./domain";
export function commitHousehold(ref: DocumentReference, edit: Edit) {
  return runTransaction(ref.firestore, async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists() || snapshot.get("version") !== 2)
      throw Error("Household not upgraded");
    const next = edit(snapshot.get("state") as State);
    tx.update(ref, { state: JSON.parse(JSON.stringify(next)) });
    return next;
  });
}
export async function scan(file: File, s: State): Promise<Purchase> {
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const response = await fetch("/api/receipt/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image, mimeType: file.type }),
  });
  if (!response.ok) throw Error("Receipt scan failed");
  const data = await response.json();
  return {
    id: id(),
    source: "gemini",
    store: data.store || "",
    date: data.dateBought || "",
    original: data,
    lines: data.items.map((line: any) => {
      const sku = findAlias(s, data.store || "", line.name);
      const item = s.items.find((i) =>
        sku ? i.id === sku.itemId : normal(i.name) === normal(line.name),
      );
      return {
        id: id(),
        itemId: item?.id ?? id(),
        name: item?.name || line.name,
        alias: line.name,
        code: sku?.code,
        variant: sku?.variant,
        unitPrice: line.unitPrice,
        basis: line.priceQuantity,
        basisUnit: line.priceUnit,
        currency: line.currency,
        discount: line.discount,
        uncertain: line.uncertain,
        category: item?.category ?? categoryFromLegacy(line.category || ""),
        purchased: line.quantity ?? 0,
        purchaseUnit: line.unit || "",
        totalPrice: line.price,
        inventoryQuantity: null,
        inventoryUnit: item?.unit || "",
        location: "",
        label: line.entries?.[0]?.label || "",
        expires: line.entries?.[0]?.expiryDate || "",
        tags: [],
      };
    }),
  };
}
