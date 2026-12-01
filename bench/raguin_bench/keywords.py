"""grep に使う語を、ノートを見ていない AI に問いの文だけから作らせる（AI エージェントが grep するときの再現）"""
from __future__ import annotations

import json
from pathlib import Path

from .llm import ask, tab_lines

PROMPT = """あなたはコーディングエージェントで、手元の Markdown 文書の山から、次の各質問の答えが書かれた文書を grep で探す。
各質問について、grep に渡す検索語を 2〜3 個選べ。文書の本文に実際に出てきそうな語にする（質問の言い回しをそのまま使う必要はない）。
出力は質問 1 つにつき 1 行で、「番号<TAB>語1<TAB>語2」の形だけ。説明・空行・コードブロックは書かない。

質問：
"""


def run(args):
    path = Path(args.queries)
    items = json.loads(path.read_text())
    key = args.key or ("kw" if args.model.startswith("claude") else "kw_" + args.model.split(":")[0])
    out = ask(PROMPT + "\n".join(f"{i}. {it['q']}" for i, it in enumerate(items)), args.model)
    kws = tab_lines(out, len(items))
    missing = [i for i, k in enumerate(kws) if not k]
    if missing:
        raise SystemExit(f"語が返ってこなかった問い：{missing}（もう一度実行してください）")
    for it, k in zip(items, kws):
        it[key] = k
    path.write_text(json.dumps(items, ensure_ascii=False, indent=1))
    print(f"{len(items)} 問に語を付けた（{key}）。例：{items[0]['q']} → {items[0][key]}")
