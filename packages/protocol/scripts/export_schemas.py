"""Write one JSON Schema per AWP message to protocol/schemas/.

Usage:
    python packages/protocol/scripts/export_schemas.py          # write files
    python packages/protocol/scripts/export_schemas.py --check  # exit 1 if files are stale
"""

import json
import sys
from pathlib import Path

from awp import ALL_MESSAGES

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "protocol" / "schemas"


def render() -> dict[str, str]:
    files: dict[str, str] = {}
    for model in ALL_MESSAGES:
        name = model.model_fields["type"].default
        schema = model.model_json_schema(by_alias=True)
        schema["$id"] = f"https://agentworld.dev/awp/0.1/{name}.json"
        files[f"{name}.json"] = json.dumps(schema, indent=2, sort_keys=True) + "\n"
    return files


def main(argv: list[str]) -> int:
    files = render()
    if "--check" in argv:
        stale = [
            n
            for n, body in files.items()
            if not (OUT / n).exists() or (OUT / n).read_text(encoding="utf-8") != body
        ]
        extra = sorted(p.name for p in OUT.glob("*.json") if p.name not in files)
        if stale or extra:
            print(f"schemas out of date: {stale + extra}; run export_schemas.py")
            return 1
        print(f"schemas up to date ({len(files)} files)")
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    for n, body in files.items():
        (OUT / n).write_text(body, encoding="utf-8", newline="\n")
    print(f"wrote {len(files)} schemas to {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
