"""raguin-bench：記事の実験を、自分のメモと JaCWIR で回す

  raguin-bench questions --vault ~/Vault --notes notes.txt --model claude:sonnet --out q_sonnet.json
  raguin-bench keywords q_sonnet.json --model claude:haiku
  raguin-bench search q_sonnet.json --index vault --grep-root ~/Vault --exclude "Private/**" --out results/vault
  raguin-bench jacwir-prep --out ~/data/jacwir --sizes 1000 10000 100000
  raguin-bench jacwir-index --root ~/data/jacwir/n10000 --name jacwir10000 --model qwen
  raguin-bench agent tasks.json --notes ~/Vault --index vault --out results/agent
"""
from __future__ import annotations

import argparse

from . import agent, jacwir, keywords, questions, search


def main():
    ap = argparse.ArgumentParser(prog="raguin-bench", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("questions", help="ノートから評価用の問いを AI に作らせる")
    p.add_argument("--vault", required=True)
    p.add_argument("--notes", required=True, help="問いの元にしてよいノートの一覧（Vault からの相対パスを 1 行に 1 つ）")
    p.add_argument("--model", default="claude:sonnet", help="claude:haiku / claude:sonnet / claude:opus / codex")
    p.add_argument("--n", type=int, default=32)
    p.add_argument("--out", required=True)
    p.set_defaults(fn=questions.run)

    p = sub.add_parser("keywords", help="grep に使う語を、ノートを見ていない AI に作らせる")
    p.add_argument("queries")
    p.add_argument("--model", default="claude:haiku")
    p.add_argument("--key", help="入れる欄の名前（既定：claude なら kw、codex なら kw_codex）")
    p.set_defaults(fn=keywords.run)

    p = sub.add_parser("search", help="grep・BM25・ベクトル・ハイブリッドで当たりを比べる")
    p.add_argument("queries")
    p.add_argument("--index", nargs="*", default=[], help="qmd の索引の名前（複数なら埋め込みを比べられる）")
    p.add_argument("--grep-root", help="grep で探すフォルダ（Vault）")
    p.add_argument("--exclude", nargs="*", default=[".obsidian/**"], help="grep から外すフォルダ（qmd の ignore と同じ形）")
    p.add_argument("--key", default="kw")
    p.add_argument("--out", default="results/search")
    p.set_defaults(fn=search.run)

    p = sub.add_parser("jacwir-prep", help="JaCWIR を落として、規模ごとに切り出す")
    p.add_argument("--out", required=True)
    p.add_argument("--sizes", type=int, nargs="*", default=[1000, 10000, 100000])
    p.add_argument("--questions", type=int, default=100)
    p.add_argument("--seed", type=int, default=0)
    p.set_defaults(fn=jacwir.prep)

    p = sub.add_parser("jacwir-index", help="切り出した文書で qmd の索引を作り、時間と大きさを記録する")
    p.add_argument("--root", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--model", default="qwen")
    p.set_defaults(fn=jacwir.index)

    p = sub.add_parser("agent", help="Claude Code に仕事を頼む形で、code・rag・grep を比べる")
    p.add_argument("tasks", help='[{"id", "q", "cwd", "keys": [["語", "別の語"], ...]}]')
    p.add_argument("--notes", required=True, help="メモのフォルダ（grep の条件で読ませる）")
    p.add_argument("--index", required=True, help="qmd の索引の名前（rag の条件で使う）")
    p.add_argument("--name", default="notes", help="MCP の名前")
    p.add_argument("--cond", nargs="*", default=["code", "rag", "grep"])
    p.add_argument("--model", default="sonnet")
    p.add_argument("--qmd-home", help="qmd の索引が別の HOME にあるとき（試験用）")
    p.add_argument("--out", default="results/agent")
    p.set_defaults(fn=agent.run)

    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
