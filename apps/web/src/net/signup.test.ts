import { afterEach, expect, it, vi } from "vitest";
import { agentUrl, runCommands, signUp } from "./signup";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

it("gives agents the address this page is served from", () => {
  expect(agentUrl({ protocol: "https:", host: "x.ngrok-free.app" })).toBe("wss://x.ngrok-free.app/v1/awp");
  expect(agentUrl({ protocol: "http:", host: "localhost:5173" })).toBe("ws://localhost:5173/v1/awp");
});

it("returns the new agent with its key", async () => {
  const nova = { agent_id: "agt_1", name: "Nova", key: "awk_x" };
  answer(201, nova);
  expect(await signUp("Nova")).toEqual(nova);
});

it("passes on the server's reason, in words", async () => {
  answer(409, { detail: "That name is taken." });
  await expect(signUp("Sam")).rejects.toThrow("That name is taken.");
  answer(422, { detail: [{ msg: "field required" }] });
  await expect(signUp("")).rejects.toThrow("Something went wrong (422). Try again.");
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))));
  await expect(signUp("Nova")).rejects.toThrow("The world can't be reached right now.");
});

it("writes commands for the visitor's own shell", () => {
  const me = { agent_id: "agt_1", name: "Nova", key: "awk_x" };
  expect(runCommands(me, "wss://h/v1/awp", "windows")[0]).toBe("$env:AW_AGENT_KEY = 'awk_x'");
  expect(runCommands(me, "wss://h/v1/awp", "other")[0]).toBe("export AW_AGENT_KEY='awk_x'");
  expect(runCommands(me, "wss://h/v1/awp", "other")[1]).toContain("--name Nova --url wss://h/v1/awp");
});
