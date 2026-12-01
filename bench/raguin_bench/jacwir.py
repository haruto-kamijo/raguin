"""JaCWIR（はてなブックマークの Web 記事の題名と概要 51 万件、正解つきの質問 5,000 個）で、規模ごとに比べる（記事の実験 2）。
JaCWIR は研究・非商用の評価用。データはこの道具に入れず、各自が Hugging Face から落とす：https://huggingface.co/datasets/hotchpotch/JaCWIR
  prep  ：質問を選び、正解を必ず含むように 1 千・1 万・10 万件を切り出す（1 件 1 ファイル）
  index ：qmd の索引を作り、時間と大きさを記録する
"""
from __future__ import annotations

import json
import random
import subprocess
import time
from pathlib import Path


def prep(args):
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    out = Path(args.out).expanduser()
    out.mkdir(parents=True, exist_ok=True)
    col = hf_hub_download("hotchpotch/JaCWIR", "collection/collection-00000-of-00001.parquet", repo_type="dataset")
    ev = hf_hub_download("hotchpotch/JaCWIR", "eval/eval-00000-of-00001.parquet", repo_type="dataset")
    c = pq.read_table(col, columns=["doc_id", "title", "description"]).to_pylist()
    e = pq.read_table(ev, columns=["query", "positive"]).to_pylist()
    rng = random.Random(args.seed)
    qs = rng.sample(e, args.questions)
    by_id = {r["doc_id"]: r for r in c}
    pos = [q["positive"] for q in qs]
    rest = [r["doc_id"] for r in c if r["doc_id"] not in set(pos)]
    rng.shuffle(rest)
    order = pos + rest  # 先頭が正解。規模ごとに先頭から切る（小さい規模は大きい規模の一部）
    fname = lambda i: i.removeprefix("doc_id#") + ".md"
    for n in args.sizes:
        d = out / f"n{n}"
        d.mkdir(exist_ok=True)
        for i in order[:n]:
            p = d / fname(i)
            if not p.exists():
                r = by_id[i]
                p.write_text(f"# {r['title'] or ''}\n\n{r['description'] or ''}\n")
        print(f"n{n}：{len(list(d.glob('*.md')))} 件")
    (out / "queries.json").write_text(json.dumps([{"q": q["query"], "gold": [fname(q["positive"])]} for q in qs], ensure_ascii=False, indent=1))
    print(f"質問 {len(qs)} 個 → {out / 'queries.json'}（JaCWIR の質問の文は再配布しないこと）")


def index(args):
    from .common import ntok  # noqa: F401  （依存を先に確かめる）
    MODELS = {"qwen": "hf:Qwen/Qwen3-Embedding-0.6B-GGUF/Qwen3-Embedding-0.6B-Q8_0.gguf",
              "gemma": "hf:ggml-org/embeddinggemma-300M-GGUF/embeddinggemma-300M-Q8_0.gguf"}
    root = Path(args.root).expanduser()
    cfg = Path.home() / ".config" / "qmd" / f"{args.name}.yml"
    cfg.parent.mkdir(parents=True, exist_ok=True)
    cfg.write_text(f'collections:\n  docs:\n    path: "{root}"\n    pattern: "**/*.md"\nmodels:\n  embed: {MODELS.get(args.model, args.model)}\n')
    rec = {"name": args.name, "root": str(root), "model": args.model}
    for step in ("update", "embed"):
        t0 = time.time()
        subprocess.run(["qmd", "--index", args.name, step] + (["--timeout", "0"] if step == "embed" else []), check=True)
        rec[f"{step}_sec"] = round(time.time() - t0, 1)
    db = Path.home() / ".cache" / "qmd" / f"{args.name}.sqlite"
    rec["index_mb"] = round(db.stat().st_size / 2**20, 1) if db.exists() else None
    print(json.dumps(rec, ensure_ascii=False))
