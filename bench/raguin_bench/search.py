"""検索の仕組みとして比べる：grep・BM25・ベクトル・ハイブリッドで、正解が 5 位以内に入るか（記事の実験 1・2）"""
from __future__ import annotations

import json
import time
from pathlib import Path

from .common import Grep, Mcp, med, ntok, rank_of


def compare(items: list[dict], indexes: list[str], root: Path | None, excludes: list[str], key: str = "kw", k: int = 5) -> dict:
    res: dict[str, list[dict]] = {}
    if root:
        g = Grep(root, excludes)
        rows = []
        for it in items:
            t0 = time.time()
            r = g.search(it[key], k)
            rows.append({"hits": r["hits"], "rank": rank_of(r["hits"], it["gold"]), "found": rank_of(r["candidates"], it["gold"]) is not None,
                         "n_files": r["n_files"], "sec": round(time.time() - t0, 3), "tok": ntok(r["matched_lines"])})
        res["grep"] = rows
    for idx in indexes:
        m = Mcp(idx)
        modes = {"BM25": lambda it: [{"type": "lex", "query": " ".join(it[key])}],
                 f"vec:{idx}": lambda it: [{"type": "vec", "query": it["q"]}],
                 f"hybrid:{idx}": lambda it: [{"type": "lex", "query": " ".join(it[key])}, {"type": "vec", "query": it["q"]}]}
        for name, fn in modes.items():
            if name == "BM25" and "BM25" in res:
                continue  # BM25 は埋め込みに関係しないので 1 回だけ
            rows = []
            for it in items:
                t0 = time.time()
                hits, sc = m.query(fn(it), limit=k)
                rows.append({"hits": hits, "rank": rank_of(hits, it["gold"]), "sec": round(time.time() - t0, 3),
                             "tok": ntok(json.dumps(sc, ensure_ascii=False, separators=(",", ":")))})
            res[name] = rows
        m.close()
    return res


def table(items: list[dict], res: dict) -> str:
    ms = list(res)
    types = list(dict.fromkeys(it.get("type", "すべて") for it in items))
    L = ["| 種類 | " + " | ".join(ms) + " |", "|---|" + "---|" * len(ms)]
    for t in types + (["全体"] if len(types) > 1 else []):
        idx = [i for i, it in enumerate(items) if t in ("全体", it.get("type", "すべて"))]
        L.append(f"| {t}（{len(idx)}） | " + " | ".join(
            f"{sum(res[m][i]['rank'] is not None for i in idx)}（1 位 {sum(res[m][i]['rank'] == 1 for i in idx)}）" for m in ms) + " |")
    L.append("| 速さ（中央値） | " + " | ".join(f"{med([r['sec'] for r in res[m]])} 秒" for m in ms) + " |")
    L.append("| 返る量（中央値・トークン） | " + " | ".join(str(med([r['tok'] for r in res[m]])) for m in ms) + " |")
    return "5 位以内に正解が入った数（かっこは 1 位）。grep の返る量は一致した行を全部読んだ場合\n\n" + "\n".join(L)


def run(args):
    items = json.loads(Path(args.queries).read_text())
    res = compare(items, args.index, Path(args.grep_root).expanduser() if args.grep_root else None, args.exclude, args.key)
    md = table(items, res)
    out = Path(args.out)
    out.with_suffix(".json").write_text(json.dumps({"items": items, "res": res}, ensure_ascii=False, indent=1))
    out.with_suffix(".md").write_text(md + "\n")
    print(md)
