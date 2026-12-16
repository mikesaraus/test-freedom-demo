import { createRoot } from "react-dom/client";
import "@portal/index.css";
declare const __DEMO_LIVE__: boolean;

// The stand-in for the server goes in first, so the app's very first request already reaches it.
if (!__DEMO_LIVE__) await import("./mock/install");
const { default: App } = await import("@portal/App");
createRoot(document.getElementById("root")!).render(<App />);
