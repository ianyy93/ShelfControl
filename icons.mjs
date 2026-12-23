import sharp from "sharp";
import { writeFileSync } from "node:fs";
const icons = [];
for (const size of [180, 192, 512, 384]) {
  const src = "shelf-" + size + ".png";
  const scale = size === 384 ? 0.78 : 1;
  await sharp(
    Buffer.from(
      `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" fill="#153f35"/><g transform="translate(256 256) scale(${scale}) translate(-256 -256)"><path d="M95 205L256 80 417 205V400H95Z" stroke="#fff6da" stroke-width="32" stroke-linejoin="round" fill="none"/><path d="M98 320H413" stroke="#fff6da" stroke-width="22"/><rect x="158" y="215" width="72" height="94" rx="16" fill="#ffaf59"/><path d="M158 195H230" stroke="#ffaf59" stroke-width="19"/><path d="M279 301Q236 193 361 182Q368 302 279 301" fill="#afe28a"/></g></svg>`,
    ),
  )
    .resize(size)
    .png()
    .toFile("public/" + src);
  if (size !== 180)
    icons.push({
      src: "/" + src,
      sizes: size + "x" + size,
      type: "image/png",
      purpose: size === 384 ? "maskable" : "any",
    });
}
writeFileSync(
  "public/manifest.json",
  JSON.stringify(
    {
      name: "ShelfControl",
      short_name: "ShelfControl",
      start_url: "/",
      display: "standalone",
      background_color: "#faf9f4",
      theme_color: "#153f35",
      icons,
    },
    null,
    2,
  ),
);
