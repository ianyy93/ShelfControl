import { it, expect, vi, afterEach } from "vitest";
import { scan } from "../src/v2/integration";
import { sample } from "../src/v2/sample";
import { mockReceipt } from "./fixture";
const file = new File(["test"], "demo.png", { type: "image/png" });
function setup(response: Response) {
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,dGVzdA==";
      onload!: () => void;
      readAsDataURL() {
        this.onload();
      }
    },
  );
  const post = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", post);
  return post;
}
afterEach(() => vi.unstubAllGlobals());
it("keeps image and MIME contract, auth and uncertain pricing separate", async () => {
  const body = { image: "dGVzdA==", mimeType: "image/png" };
  const post = setup(Response.json(mockReceipt(body)));
  const p = await scan(file, sample, { Authorization: "Bearer fixture" });
  expect(post.mock.calls[0][0]).toBe("/api/receipt/scan");
  expect(JSON.parse(post.mock.calls[0][1].body)).toEqual(body);
  expect(post.mock.calls[0][1].headers.Authorization).toBe("Bearer fixture");
  expect(p.lines[0]).toMatchObject({
    uncertain: true,
    purchased: 0.6,
    inventoryQuantity: null,
    totalPrice: 1.79,
    unitPrice: 2.99,
  });
  expect(() => mockReceipt({ ...body, image: "" })).toThrow();
});
it.each([400, 403, 429, 500])(
  "rejects status %i without exposing upstream details",
  async (status) => {
    setup(Response.json({ error: "sensitive" }, { status }));
    await expect(scan(file, sample)).rejects.toThrow("Receipt scan failed");
  },
);
it("rejects malformed responses", async () => {
  setup(Response.json({ items: [{}] }));
  await expect(scan(file, sample)).rejects.toThrow("Invalid receipt response");
});
