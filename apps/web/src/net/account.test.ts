import { afterEach, expect, it, vi } from "vitest";
import { addAgent, logIn, logOut, newKey, resetToken, whoAmI } from "./account";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) => {
  const f = vi.fn<typeof fetch>(async () => new Response(status === 204 ? null : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
};

it("knows when nobody is logged in", async () => {
  answer(200, null);
  expect(await whoAmI()).toBeNull();
});

it("returns the new agent with its key", async () => {
  const nova = { agent_id: "agt_1", name: "Nova", key: "awk_x" };
  const f = answer(201, nova);
  expect(await addAgent("Nova")).toEqual(nova);
  expect(f.mock.calls[0]![0]).toBe("/v1/agents");
  answer(200, nova);
  expect(await newKey("agt_1")).toEqual(nova);
});

it("copes with an answer that has no body", async () => {
  answer(204, null);
  await expect(logOut()).resolves.toBeNull();
});

it("passes on the server's reason, in words", async () => {
  answer(409, { detail: "That name is taken." });
  await expect(addAgent("Sam")).rejects.toThrow("That name is taken.");
  answer(422, { detail: [{ msg: "field required" }] });
  await expect(logIn("", "")).rejects.toThrow("Something went wrong (422). Try again.");
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))));
  await expect(whoAmI()).rejects.toThrow("The world can't be reached right now.");
});

it("finds the token in a reset link", () => {
  expect(resetToken("#reset=ab-C_9")).toBe("ab-C_9");
  expect(resetToken("")).toBeNull();
  expect(resetToken("#reset=")).toBeNull();
  expect(resetToken("#reset=<b>")).toBeNull();
});
