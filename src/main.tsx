import { createRoot } from "react-dom/client";
import Review from "./v2/Review";
import { openCopy } from "./v2/privateStock";
const root = createRoot(document.getElementById("root")!);
if (import.meta.env.MODE === "hosted") {
  import("./v2/Hosted")
    .then(({ default: Hosted }) => root.render(<Hosted />))
    .catch(() =>
      root.render(<p role="alert">Staging configuration unavailable</p>),
    );
} else if (import.meta.env.MODE === "emulator") {
  import("./v2/Staging").then(({ default: Staging }) =>
    root.render(<Staging />),
  );
} else
  void loadPreview().catch(() =>
    root.render(
      <p role="alert">
        Cannot open private browser storage. Check site permissions and reload.
        Existing records have not been replaced.
      </p>,
    ),
  );

async function loadPreview(items?: import("./v2/domain").Item[]) {
  const copy = await openCopy(items);
  if (copy)
    root.render(
      <Review
        key="private"
        repo={copy.repo}
        endCopy={async () => {
          await copy.remove();
          await loadPreview();
        }}
      />,
    );
  else root.render(<Review key="sample" startCopy={loadPreview} />);
  scrollTo(0, 0);
}
