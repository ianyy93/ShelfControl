import assert from "node:assert/strict";
export function mockReceipt(body: any) {
  assert(
    typeof body.image === "string" &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(body.image) &&
      /^image\/(png|jpeg|webp)$/.test(body.mimeType),
  );
  return {
    store: "Mock Market",
    dateBought: "2026-01-03",
    items: [
      {
        name: "Carrots",
        category: "vegetables",
        quantity: 0.6,
        unit: "kg",
        unitPrice: 2.99,
        priceQuantity: 1,
        priceUnit: "kg",
        price: 1.79,
        currency: "CAD",
        uncertain: true,
      },
    ],
  };
}
