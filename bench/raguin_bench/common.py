"""共通の部品：トークンの数え方、qmd の MCP を常駐させて呼ぶ道具、grep、採点"""
from __future__ import annotations

import fnmatch
import json
import os
import subprocess
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def _tokenizer():
    # Claude のトークナイザーは手元で使えないので、Qwen3 のトークナイザーで近似する（日本語にも英語にも対応）
    from tokenizers import Tokenizer
    return Tokenizer.from_pretrained("Qwen/Qwen3-Embedding-0.6B")


def ntok(s: str) -> int:
    return len(_tokenizer().encode(s).ids)


class Mcp:
    """qmd の MCP サーバー（stdio）を 1 つ立てたまま、JSON-RPC で呼ぶ"""

    def __init__(self, index: str):
        self.p = subprocess.Popen(["qmd", "--index", index, "mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True)
        self.n = 0
        init = self.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "raguin-bench", "version": "0"}})
        self.instructions = init.get("result", {}).get("instructions", "")
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _send(self, msg):
        self.p.stdin.write(json.dumps(msg) + "\n")
        self.p.stdin.flush()

    def call(self, method, params=None):
        self.n += 1
        self._send({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}})
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError("qmd mcp が止まった")
            msg = json.loads(line)
            if msg.get("id") == self.n:
                return msg

    def query(self, searches: list[dict], limit=5, rerank=False) -> tuple[list[str], dict]:
        r = self.call("tools/call", {"name": "query", "arguments": {"searches": searches, "limit": limit, "rerank": rerank}})
        sc = r.get("result", {}).get("structuredContent") or {}
        files = [h["file"].removeprefix("qmd://").split("/", 1)[-1].split("?")[0] for h in sc.get("results", [])]
        return files, sc

    def close(self):
        self.p.terminate()


def excluded(rel: str, excludes: list[str]) -> bool:
    """qmd の ignore と同じ形の glob（"Private/**"・"**/drafts/**"・"*.tmp.md"）で外すか"""
    for e in excludes:
        if e.endswith("/**"):
            d = e[:-3]
            if d.startswith("**/"):
                if f"/{d[3:]}/" in f"/{rel}":
                    return True
            elif rel == d or rel.startswith(d + "/"):
                return True
        elif fnmatch.fnmatch(rel, e):
            return True
    return False


def md_files(root: Path, excludes: list[str]) -> list[str]:
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = os.path.relpath(dirpath, root)
        dirnames[:] = [d for d in dirnames if not d.startswith(".") and d != "node_modules"]
        for f in filenames:
            rel = f if rel_dir == "." else f"{rel_dir}/{f}"
            if f.endswith(".md") and not excluded(rel, excludes):
                out.append(rel)
    return sorted(out)


class Grep:
    """エージェントが grep で探すときの再現：語をすべて含むファイル（AND）を、一致した行の多い順に。0 件ならどれかを含むファイル（OR）"""

    def __init__(self, root: Path, excludes: list[str]):
        self.root = root
        self.files = md_files(root, excludes)
        self.text = {f: (root / f).read_text(errors="ignore") for f in self.files}

    def search(self, words: list[str], k=5) -> dict:
        hit = [f for f in self.files if all(w in self.text[f] for w in words)]
        mode = "and"
        if not hit:
            hit, mode = [f for f in self.files if any(w in self.text[f] for w in words)], "or"
        lines = {f: [ln for ln in self.text[f].splitlines() if any(w in ln for w in words)] for f in hit}
        ranked = sorted(hit, key=lambda f: -len(lines[f]))
        matched = "\n".join(f"{f}:{ln}" for f in ranked for ln in lines[f])
        return {"hits": ranked[:k], "candidates": ranked, "mode": mode, "n_files": len(hit), "matched_lines": matched}


def rank_of(hits: list[str], gold: list[str]):
    norm = lambda p: p.removesuffix(".md").lower()
    g = {norm(x) for x in gold}
    for i, h in enumerate(hits):
        if norm(h) in g:
            return i + 1
    return None


def med(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else None
