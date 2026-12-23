import type { ViteDevServer, PreviewServer } from "vite";
export function mockScan(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/receipt/scan", (req, res) => {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end();
      return;
    }
    req.resume();
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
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
      }),
    );
  });
}
