import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useWorld } from "./store/world";
import "./styles.css";

// Handy from the browser console: agentWorld.getState().setSelected("agt_…")
(window as unknown as { agentWorld: typeof useWorld }).agentWorld = useWorld;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
