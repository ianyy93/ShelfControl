import { findAlias } from "./domain";
import {
  id,
  normal,
  categoryFromLegacy,
  type State,
  type Purchase,
} from "./domain";
export async function scan(
  file: File,
  s: State,
  headers: Record<string, string> = {},
): Promise<Purchase> {
  if (!file.type.startsWith("image/") || file.size > 6000000)
    throw Error("Choose a receipt image up to 6 MB");
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const response = await fetch("/api/receipt/scan", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ image, mimeType: file.type }),
  });
  if (!response.ok) throw Error("Receipt scan failed");
  const data = await response.json();
  if (
    typeof data?.store !== "string" ||
    !Array.isArray(data.items) ||
    !data.items.length ||
    data.items.length > 80 ||
    data.items.some(
      (x: any) =>
        typeof x?.name !== "string" ||
        !Number.isFinite(x.quantity) ||
        x.quantity <= 0 ||
        typeof x.unit !== "string" ||
        !Number.isFinite(x.price) ||
        x.price < 0,
    )
  )
    throw Error("Invalid receipt response");
  return {
    id: id(),
    source: "gemini",
    receiptRef: data.receiptRef,
    subtotal: data.subtotal,
    total: data.total,
    tax: data.tax,
    discount: data.discount,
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
