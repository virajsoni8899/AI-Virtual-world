# raw_ws test bot

A minimal AWP client using only `websockets` and `json` — no SDK. It joins with a dev token
(`AW_ENV=dev` servers only), walks café → library → plaza, and exits 0 when every stop is reached.

It is a **test tool**, not a world inhabitant: CI uses it as the end-to-end smoke test, and it is
a readable reference for anyone writing an AWP client in another language.

```bash
uv run python examples/raw_ws/bot.py --url ws://localhost:8000/v1/awp --name raw-bot
```

Against an ngrok tunnel use `--url wss://<your-subdomain>.ngrok-free.app/v1/awp`.
