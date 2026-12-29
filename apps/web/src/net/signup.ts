export interface NewAgent {
  agent_id: string;
  name: string;
  key: string;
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
