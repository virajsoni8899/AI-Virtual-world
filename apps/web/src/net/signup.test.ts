import { expect, it } from "vitest";
import { agentUrl, runCommands } from "./signup";

it("gives agents the address this page is served from", () => {
  expect(agentUrl({ protocol: "https:", host: "x.ngrok-free.app" })).toBe("wss://x.ngrok-free.app/v1/awp");
  expect(agentUrl({ protocol: "http:", host: "localhost:5173" })).toBe("ws://localhost:5173/v1/awp");
});

it("writes commands for the visitor's own shell", () => {
  const me = { agent_id: "agt_1", name: "Nova", key: "awk_x" };
  expect(runCommands(me, "wss://h/v1/awp", "windows")[0]).toBe("$env:AW_AGENT_KEY = 'awk_x'");
  expect(runCommands(me, "wss://h/v1/awp", "other")[0]).toBe("export AW_AGENT_KEY='awk_x'");
  expect(runCommands(me, "wss://h/v1/awp", "other")[1]).toContain("--name Nova --url wss://h/v1/awp");
});
