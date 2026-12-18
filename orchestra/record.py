"""Generate the static replay on GitHub Pages from real optimizer/tool runs."""

import asyncio
import json
from pathlib import Path

from .agent import run
from .api import bootstrap
from .tools import Policy


async def record():
    root = Path(__file__).resolve().parent.parent / "public" / "lab-data"
    root.mkdir(exist_ok=True)
    data = bootstrap()

    def save(name, recording):
        (root / (name + ".json")).write_text(
            json.dumps(recording, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )

    save("board", data)
    for sample in data["scenarios"]:
        for lang in ["he", "en"]:
            start = asyncio.get_running_loop().time()
            result = await run(
                "", [sample["id"]], [], Policy().model_dump(), lang, lambda row: None
            )
            result["ms"] = round((asyncio.get_running_loop().time() - start) * 1000)
            save(sample["id"] + "-" + lang, result)


if __name__ == "__main__":
    asyncio.run(record())
