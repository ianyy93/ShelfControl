import { readFileSync as read, writeFileSync, readdirSync } from "node:fs";
const asset = (ext) =>
  read(
    "dist/assets/" + readdirSync("dist/assets").find((f) => f.endsWith(ext)),
    "utf8",
  );
const icon =
  "data:image/png;base64," + read("public/shelf-192.png").toString("base64");
writeFileSync(
  "ShelfControl.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"><title>ShelfControl sample</title><style>${asset(".css")}</style><div id="root"></div><script type="module">${asset(".js").replaceAll("/shelf-192.png", icon).replaceAll("</script", "<\\/script")}</script></html>`,
);
