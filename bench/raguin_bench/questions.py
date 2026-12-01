"""自分の Vault のノートから、検索の評価用の問いを AI に作らせる（4 種類：言い換え・表記ゆれ・固有名詞や数字・語が一致）。
同じ指示を複数のモデルに渡すと、問いを作る人の癖による偏りを見られる（記事の実験 1）"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

from .llm import ask, first_json_array

TYPES = ["言い換え", "表記ゆれ", "固有名詞・数字", "語が一致"]

PROMPT = """あなたは検索方式（grep・BM25・ベクトル検索・ハイブリッド）の比較実験の「問いを作る係」。
下の候補ノートだけを読み、それぞれの答えが候補ノートのどれかにある問いを作る。検索の対象は Vault 全体なので、候補以外のノートと内容が重なりやすい問いは避ける。

決まり：
- 読んでよいのは候補ノートだけ（作業フォルダからの相対パス）。ほかのファイルは開かない。ファイルは書き換えない
- 問いは {n} 個。4 種類を同じ数ずつ
  - 言い換え：ノートに出てくる内容語（名詞・動詞）を使わずに言い換えて尋ねる。人が中身だけ覚えているときの問い
  - 表記ゆれ：ノートの語を別の書き方（英語⇔カタカナ⇔漢字、略語⇔正式名、大文字小文字）にして尋ねる
  - 固有名詞・数字：ノートにある人名・型番・数値・識別子を手がかりに尋ねる
  - 語が一致：ノートの題名や見出しの語をそのまま使って尋ねる（対照）
- 同じノートは 3 問まで。正解のノート（gold）は 1 本（どちらでも自然なときだけ 2 本）
- 問いの文は 10〜40 字くらい
- 出力は JSON の配列だけ。各要素は {{"type": "言い換え", "q": "問いの文", "gold": ["候補ノートの相対パス"]}}。type は {types} のどれか

候補ノート：
{notes}
"""


def make(vault: Path, notes: list[str], model: str, n: int = 32) -> list[dict]:
    prompt = PROMPT.format(n=n, types="・".join(TYPES), notes="\n".join(f"- {x}" for x in notes))
    items = first_json_array(ask(prompt, model, cwd=str(vault), tools=True))
    cand = set(notes)
    bad = [it for it in items if it.get("type") not in TYPES or not set(it.get("gold", [])) <= cand]
    if bad:
        print(f"⚠ 形の違う問いを {len(bad)} 個外した（種類が違う・正解が候補ノートに無い）")
    items = [it for it in items if it not in bad]
    print(f"{model}：{len(items)} 問 {dict(Counter(it['type'] for it in items))}")
    return items


def run(args):
    vault = Path(args.vault).expanduser()
    notes = [ln.strip() for ln in Path(args.notes).read_text().splitlines() if ln.strip() and not ln.startswith("#")]
    items = make(vault, notes, args.model, args.n)
    Path(args.out).write_text(json.dumps(items, ensure_ascii=False, indent=1))
    print(f"→ {args.out}")
