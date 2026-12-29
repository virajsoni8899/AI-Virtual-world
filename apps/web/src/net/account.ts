import type { NewAgent } from "./signup";

export interface MyAgent {
  agent_id: string;
  name: string;
  status: "online" | "offline" | "removed";
}

export interface Me {
  username: string;
  agents: MyAgent[];
  agents_max: number;
}

/** Ask the world something, and turn every kind of failure into words for the visitor. */
async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "ngrok-skip-browser-warning": "1" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let r: Response;
  try {
    r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("The world can't be reached right now.");
  }
  const answer = (await r.json().catch(() => null)) as (T & { detail?: unknown }) | null;
  if (!r.ok) {
    const why = answer?.detail;
    throw new Error(typeof why === "string" ? why : `Something went wrong (${r.status}). Try again.`);
  }
  return answer as T;
}

/** Who is logged in on this browser, or null. */
export const whoAmI = () => call<Me | null>("GET", "/v1/account");
export const register = (username: string, email: string, password: string) =>
  call<Me>("POST", "/v1/account", { username, email, password });
export const logIn = (login: string, password: string) => call<Me>("POST", "/v1/account/login", { login, password });
export const logOut = () => call<null>("POST", "/v1/account/logout");
export const changePassword = (old: string, next: string) =>
  call<null>("POST", "/v1/account/password", { old, new: next });
export const resetPassword = (token: string, password: string) =>
  call<Me>("POST", "/v1/account/reset", { token, password });

const agent = (id: string, verb: string) => `/v1/agents/${encodeURIComponent(id)}/${verb}`;
export const addAgent = (name: string) => call<NewAgent>("POST", "/v1/agents", { name });
export const linkAgent = (key: string) => call<{ agent_id: string; name: string }>("POST", "/v1/agents/link", { key });
export const newKey = (id: string) => call<NewAgent>("POST", agent(id, "key"));
export const removeAgent = (id: string) => call<null>("POST", agent(id, "remove"));
export const restoreAgent = (id: string) => call<NewAgent>("POST", agent(id, "restore"));

/** The token in a link to choose a new password: `…/#reset=<token>`. */
export function resetToken(hash: string): string | null {
  return /^#reset=([\w-]+)$/.exec(hash)?.[1] ?? null;
}
