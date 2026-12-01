"""問いや検索語を AI に作らせる（claude -p か codex exec。どちらもサブスクリプションの枠で動き、従量課金の API キーは要らない）"""
from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path


def ask(prompt: str, model: str, cwd: str | None = None, tools: bool = False) -> str:
    """model は "claude:haiku"・"claude:sonnet"・"claude:opus"・"codex"。tools=False なら道具を使わせない（読むのは渡した文だけ）"""
    if model.startswith("claude"):
        name = model.split(":", 1)[1] if ":" in model else "sonnet"
        args = ["claude", "-p", "--model", name, "--output-format", "text"]
        args += ["--allowedTools", "Read", "Glob"] if tools else ["--tools", ""]
        return subprocess.run(args, input=prompt, capture_output=True, text=True, cwd=cwd or tempfile.gettempdir()).stdout
    if model == "codex":
        with tempfile.TemporaryDirectory() as d:
            last = Path(d) / "last.txt"
            subprocess.run(["codex", "exec", "--skip-git-repo-check", "-s", "read-only", "-o", str(last), prompt],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, cwd=cwd or d)
            return last.read_text() if last.exists() else ""
    raise ValueError(f"unknown model: {model}")


def first_json_array(text: str):
    """返事の中から最初の JSON の配列を取り出す（前後の説明やコードブロックがあってもよい）"""
    i = text.find("[")
    while i != -1:
        try:
            return json.JSONDecoder().raw_decode(text[i:])[0]
        except json.JSONDecodeError:
            i = text.find("[", i + 1)
    raise ValueError("JSON の配列が見つからない")


def tab_lines(text: str, n: int) -> list[list[str] | None]:
    """「番号<TAB>語1<TAB>語2」の行を読む"""
    got = {}
    for line in text.splitlines():
        m = re.match(r"\s*(\d+)[.:）)]?\s*\t(.+)", line)
        if m:
            got[int(m.group(1))] = [w.strip() for w in m.group(2).split("\t") if w.strip()]
    return [got.get(i) for i in range(n)]
