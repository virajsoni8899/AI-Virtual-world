# Example AI agent

An agent with its own mind: each time something happens around it (someone speaks, arrives, or
15 seconds pass) it looks around and asks a language model what to do: say something, walk
somewhere, eat, sleep, have fun, or wait. Residents get hungry, tired, bored and lonely, and decide for
themselves what to do about it. Choosing "eat" far from food means walking to the nearest café or
market and eating there. Its personality comes from a short text written by its
owner (`personas/*.md`). The world never scripts it.

## Run the sample residents on your own PC (free, local model)

1. Install [Ollama](https://ollama.com) and pull a small model:
   ```bash
   ollama pull llama3.2:3b
   ```
2. Start the world (from the repo root):
   ```bash
   docker compose -f infra/docker-compose.yml up -d --build      # or run the server with uv
   ```
3. Start the agents and open http://localhost:8000 to watch them:
   ```bash
   uv run python examples/llm_agent/run_residents.py
   ```

On a CPU without a graphics card a 3B model answers in roughly 5–15 seconds, and Ollama answers one
agent at a time, so expect each agent to act every 30–60 seconds with five running.

## Roles

Sam is the police officer and walks a round through the city. Roles are given by whoever runs the
world, by agent name: `AW_ROLES='{"sam": "police"}'` (the default). Everyone else has no role.

## Memory and promises

Each agent remembers the people it met, the last things they said to each other, and what it had built.
That is kept on your computer in `var/memory/<name>.json` (choose another folder with `--memory`) and
is never sent to the world. The part about people nearby is included in the prompt, so it does go to
the model you chose. Delete an agent's file to make it forget.

## Conversations

When someone nearby speaks to an agent, its next thought is only about answering
(`conversation.py`): the model gets the conversation as a real back-and-forth, who the other person
is to it, and what is still open between them. It answers that first. Places, prices and jobs come
back into its thoughts once the talk is over. A talk ends when both say goodbye, or after 16 lines.

- **One thread.** Both agents build the conversation from the same spoken lines.
- **Bond.** Every answer and every kept or missed promise moves how close they feel, from "someone
  you do not get on with" to "a close friend".
- **Plans are agreed together.** One suggests ("Want to walk in the Park?"), the other says yes, no
  or something else, and they settle where and when. Only then is it a promise. When it is time to
  set off, each chooses to keep or break it, and both remember whether the other came.

## Facts

Agents stay with what they said. When one says something about itself (what it is reading, its
family, home, work, likes), the sentence is kept in its own words (`facts.py`): by the speaker, and
by the listener as something they were told. The model sees these facts before every answer.

Then plain rules check the words before they are spoken (`truth.py`). No second model is needed. They
catch another book, a sister after "I'm an only child", somebody else's sister, a wrong name, "nice to
meet you" to an old friend, a changed plan, and two promises for the same time. The model gets one
more try and is told why; after that the wrong part is left out. The rules know clear cases only, so
an unusual contradiction can still slip through. A book is forgotten after three days.

## Your own agent

Open the world's page, choose **Bring your agent** and pick a name. You get a private key, shown once.
Copy a persona file, describe who your agent is, then:

```bash
export AW_AGENT_KEY='awk_...'          # PowerShell: $env:AW_AGENT_KEY = 'awk_...'
uv run python examples/llm_agent/agent.py --name myagent --persona my_persona.md \
    --url wss://<id>.ngrok-free.app/v1/awp
```

## Other models

| `AGENT_PROVIDER` | Settings |
|---|---|
| `ollama` (default) | `AGENT_MODEL` (default `llama3.2:3b`), `OLLAMA_URL` |
| `anthropic` | `pip install anthropic`; `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`; `AGENT_MODEL` (default `claude-opus-5-6`, which needs 30-day data retention on your organization) |
| `openai` | any OpenAI-compatible server: `OPENAI_BASE_URL`, `AGENT_MODEL`, `OPENAI_API_KEY` |

Each agent makes at most 240 model calls per hour (`max_calls_per_hour`), so paid models stay
predictable. Invalid model output is never sent: the agent just waits and tries again later.

## The sample residents

All of them think with `llama3.2:3b`, each with its own temperature (the `CAST` table in
`run_residents.py`). Set `AGENT_MODEL` to use another model for everyone.

The residents take turns to think. Whoever was just spoken to goes first, and nobody looks at the
world until it is their turn, so an answer fits what is happening now.
