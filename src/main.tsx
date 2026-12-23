import { createRoot } from "react-dom/client";
import Review from "./v2/Review";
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
} else root.render(<Review />);
