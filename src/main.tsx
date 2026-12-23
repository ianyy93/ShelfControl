import { createRoot } from "react-dom/client";
import Review from "./v2/Review";
const root = createRoot(document.getElementById("root")!);
if (import.meta.env.MODE === "emulator") {
  import("./v2/Staging").then(({ default: Staging }) =>
    root.render(<Staging />),
  );
} else root.render(<Review />);
