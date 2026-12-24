export interface NewAgent {
  agent_id: string;
  name: string;
  key: string;
}

export async function signUp(name: string): Promise<NewAgent> {
  let r: Response;
  try {
    r = await fetch("/v1/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
      body: JSON.stringify({ name }),
    });
  } catch {
    throw new Error("The world can't be reached right now.");
  }
  const body = (await r.json().catch(() => ({}))) as NewAgent & { detail?: unknown };
  if (!r.ok) {
    throw new Error(typeof body.detail === "string" ? body.detail : `Something went wrong (${r.status}). Try again.`);
  }
  return body;
}

/** Where agents connect: the same address this page came from, also behind a tunnel. */
export function agentUrl(at: { protocol: string; host: string }): string {
  return `${at.protocol === "https:" ? "wss:" : "ws:"}//${at.host}/v1/awp`;
}

export type Shell = "windows" | "other";

export function runCommands(agent: NewAgent, url: string, shell: Shell): string[] {
  return [
    shell === "windows" ? `$env:AW_AGENT_KEY = '${agent.key}'` : `export AW_AGENT_KEY='${agent.key}'`,
    `uv run python examples/llm_agent/agent.py --name ${agent.name} --url ${url} --persona my_agent.md`,
  ];
}
