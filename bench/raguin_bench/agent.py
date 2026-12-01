"""AI エージェント（Claude Code）に仕事を頼む形で比べる（記事の実験 3〜5）。
  code：作業フォルダだけ（メモを使わない） / rag：MCP（qmd）＋作業フォルダ / grep：メモを Grep・Read で探す＋作業フォルダ
どの条件も --setting-sources project,local でユーザーの CLAUDE.md を読まず、条件ごとの指示だけを渡す。
答えに正解の要点の語（tasks の "keys"：どれか 1 つを含む語のリストのリスト）が入っているかで機械的に採点する。最後は目で確かめること。
注意：正解を書いたファイル（tasks.json など）を、作業フォルダから見えない場所に置く（1 回目の実験はここから答えが漏れた）。
"""
from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path

from .common import med, ntok

TAIL = "\n\n答えは短く。根拠にしたファイルやノートの名前も書く。調べるだけで、ファイルは書き換えない。"


def conditions(notes: Path, index: str, name: str, qmd_home: str | None = None) -> dict:
    rag = (f"# メモ\n- 本人の過去の判断・調べたことの結論・物の置き場所が要るときだけ、MCP `{name}` の query で引く"
           "（searches に lex＝語・vec＝問いの文、limit:5・rerank:false）。中身は get で要る行だけ読む")
    return {
        "code": {"prompt": f"本人のメモ（{notes}）は使わない。作業フォルダのコードと文書だけで調べて答える。", "mcp": {}, "tools": [], "dirs": []},
        "rag": {"prompt": rag, "mcp": {name: {"command": "qmd", "args": ["--index", index, "mcp"], **({"env": {"HOME": qmd_home}} if qmd_home else {})}},
                "tools": [f"mcp__{name}__query", f"mcp__{name}__get"], "dirs": []},
        "grep": {"prompt": f"# メモ\n- 本人の過去の判断・調べたことの結論・物の置き場所が要るときだけ、{notes} の Markdown を Grep・Read で調べる",
                 "mcp": {}, "tools": [], "dirs": [str(notes)]},
    }


def summarize(log: Path) -> dict:
    tools, read_tok, answer, usage = [], 0, "", {}
    for line in log.read_text().splitlines():
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        if d.get("type") == "assistant":
            tools += [c["name"] for c in d["message"]["content"] if c["type"] == "tool_use"]
        elif d.get("type") == "user":
            for c in d["message"]["content"]:
                if isinstance(c, dict) and c.get("type") == "tool_result":
                    t = c["content"] if isinstance(c["content"], str) else "".join(x.get("text", "") for x in c["content"] if isinstance(x, dict))
                    read_tok += ntok(t)
        elif d.get("type") == "result":
            answer, usage = d.get("result", ""), d.get("usage", {})
    total_in = sum(usage.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    return {"n_tools": len(tools), "tools": tools, "read_tok": read_tok, "total_in": total_in, "answer": answer}


def run(args):
    tasks = json.loads(Path(args.tasks).read_text())
    notes = Path(args.notes).expanduser().resolve()
    conds = conditions(notes, args.index, args.name, args.qmd_home)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    deny = [f"Read(/{Path(args.tasks).resolve().parent}/**)"]  # 正解を置いたフォルダは読ませない
    res = {}
    for t in tasks:
        for c in args.cond:
            cd = conds[c]
            log = out / f"{t['id']}_{c}.jsonl"
            cmd = ["claude", "-p", t["q"] + TAIL, "--model", args.model, "--output-format", "stream-json", "--verbose",
                   "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", json.dumps({"mcpServers": cd["mcp"]}),
                   "--append-system-prompt", cd["prompt"], "--allowedTools", "Read", "Grep", "Glob", *cd["tools"], "--disallowedTools", *deny]
            for d in cd["dirs"]:
                cmd += ["--add-dir", d]
            t0 = time.time()
            with open(log, "w") as f:
                subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, cwd=os.path.expanduser(t.get("cwd", ".")), timeout=900)
            r = summarize(log) | {"sec": round(time.time() - t0, 1)}
            if t.get("keys"):
                r["correct"] = all(any(k in r["answer"] for k in alts) for alts in t["keys"])
            res[f"{t['id']}/{c}"] = r
            print(f"{t['id']}/{c}  {'○' if r.get('correct') else '×' if 'correct' in r else '-'}  {r['sec']}s  道具 {r['n_tools']}  読んだ {r['read_tok']}  入力の合計 {r['total_in']}")
    (out / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    for c in args.cond:
        rows = [v for k, v in res.items() if k.endswith("/" + c)]
        print(f"{c}：正解 {sum(r.get('correct', False) for r in rows)}/{len(rows)}  読んだ量（中央値）{med([r['read_tok'] for r in rows])}"
              f"  入力の合計 {sum(r['total_in'] for r in rows)}  時間（中央値）{med([r['sec'] for r in rows])} 秒")
