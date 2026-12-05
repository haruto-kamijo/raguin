# RAGuin

**RAGuin は、[qmd](https://github.com/tobi/qmd)（手元で動く Markdown の検索。MIT）を、Obsidian の Vault と Claude Code・Codex・Antigravity（agy）につなぐための導入の道具です。** 検索そのもの（索引づくり・BM25・ベクトル検索・MCP のサーバー）は qmd が行います。RAGuin が行うのは、その設定と、AI エージェントへの登録・「いつ引くか」の指示・索引の自動更新と、それらを全部戻すことです。
RAG（検索で見つけた部分だけを AI に渡す仕組み）と、索引（sakuin）から名付けました。

- 1 つのコマンドで、検索の索引づくり・MCP の登録・「いつ引くか」の指示・索引の自動更新までを入れます。1 つのコマンドで全部戻せます
- メモをどこかに送って索引を作ることはありません
- 毎回の会話に増えるのは約 480 トークン（MCP の説明と指示の 3 行）。メモを引いたときだけ、上位 5 件の抜粋（約 1,000 トークン）が AI に渡ります

検証の記事：[Obsidianで作った第2の脳をAIエージェントの知識に変える道具「RAGuin」を作って、grepと比べてみた（Qiita）](https://qiita.com/haruto-kamijo/items/fc7982b3ec04f2c5f1da)

English summary is at the bottom.

## 何が変わるか

```
Obsidian の Vault ──commit・pull のたび（git のフック）──▶ qmd の索引を更新（変わったノートだけ）
                                                          │
Claude Code・Codex ──MCP の query：語と文を渡す──▶ 上位 5 件のパスと抜粋 ──▶ 要る行だけ読む
```

記事の実験（自分の Vault 230 本、Claude Code に 12 問 × 3 条件 × 2 回）では、答えがメモにしか無い問いで、メモを使わない場合は 8 回中 0 回、RAGuin を入れた場合は 8 回中 8 回正解しました。
メモが数百本なら、AI エージェントにメモの grep を許すだけでもほぼ同じ結果になります。RAGuin が効くのは、メモが増えたときや、言い換え・表記ゆれで探すことが多いときの手間です（詳しくは記事）。

## 必要なもの

- Node.js 22 以上（qmd が要るため）
- Claude Code・Codex・Antigravity（agy）のどれか（いくつでもよい）
- macOS と Windows 11 で試しています（Windows は Git for Windows が要ります。git のフックは Git の sh で動きます）。Linux でも動く見込みです
- ディスク：埋め込みのモデル（Qwen3-Embedding-0.6B で約 640MB、gemma で約 330MB）と索引（メモ 230 本で約 9MB、短い文書 1 万件で約 75MB）

## 入れる

```bash
npx raguin setup
```

リポジトリから動かすときは、`git clone` したフォルダで `npx raguin` を `node bin/raguin.mjs` に読み替えてください。

聞かれること：

1. Vault のフォルダ
2. 名前（MCP の名前と索引の名前。例：`notes`）
3. **AI に読ませたくないフォルダ**（個人的なメモ・秘密など。索引に入らず、AI からは引けません）
4. 指示を CLAUDE.md・AGENTS.md に足してよいか（足す内容を見せてから聞きます）
5. Vault の git のフックを入れてよいか（Vault が git の管理下にあるときだけ）

問いに答えずに入れるとき：

```bash
npx raguin setup --vault ~/Documents/MyVault --name notes --exclude "Private,Journal" --yes
```

| オプション | 意味 |
|---|---|
| `--exclude "A,B/**"` | 索引に入れないフォルダ（`.obsidian`・`.trash`・`.git` はいつも外す） |
| `--model qwen\|gemma` | 埋め込みのモデル。既定は `qwen`（日本語のメモでよく当たった）。`gemma` は軽くて速い（英語や Web 記事向き） |
| `--lang ja\|en` | 指示の言葉 |
| `--no-claude` / `--no-codex` / `--no-agy` | 入れない AI エージェントを選ぶ（既定は、入っているもの全部） |
| `--gpu auto\|cuda\|vulkan\|metal\|cpu` | 埋め込み（索引づくり・自動更新）と検索に使う GPU。既定の `auto` は使えるもの（Metal・Vulkan・CUDA）を qmd が選び、無ければ CPU。GPU が不調な PC は `cpu`。NVIDIA の GPU で CUDA を使うなら `cuda`（CUDA のランタイムが要ります。Windows で qmd が CUDA 版をビルドし直すときは、長いパスを有効にしておく） |
| `--mcp-cpu` | MCP のサーバー（検索）を CPU だけで動かす。内蔵 GPU の PC では、1 回目の検索が速く、常駐のメモリも少なくなる（下の「必要なメモリと速さ」）。索引づくりは GPU のまま。Windows では setup が聞きます |
| `--no-instructions` / `--no-hooks` / `--no-index` | 指示・フック・索引づくりを飛ばす |

## 使う

新しく開いた Claude Code・Codex・agy の会話で、ふつうに頼むだけです。必要なときに AI が自分でメモを引きます。

```
> 前に、ローカルの小型 LLM でタスクの仕分けを試したことはある？ 結果は？
（AI が MCP でメモを引き、該当するノートだけを読んで答える）
```

agy は、MCP の道具を初めて使うときに許可を聞きます。`agy -p`（頼まれずに動くモード）では聞けないので、その会話の設定で許可を渡してください：
`agy -p "…" --settings '{"permissions":{"allow":["mcp(notes/query)","mcp(notes/get)"]}}'`（`notes` は setup で付けた名前）

```bash
npx raguin doctor      # 索引の本数・MCP の登録・指示・フック・最後の自動更新を確かめる
npx raguin refresh     # 索引を今すぐ新しくする（Vault が git でないときはこれを使う）
npx raguin list        # 入れた Vault の一覧
```

## setup が変えるもの と 戻し方

| 変えるもの | 場所 |
|---|---|
| qmd の設定 | `~/.config/qmd/<名前>.yml` |
| 索引 | `~/.cache/qmd/<名前>.sqlite` |
| MCP の登録 | Claude Code：`claude mcp add -s user`（`~/.claude.json`）／ Codex：`codex mcp add`（`~/.codex/config.toml`。先に写しを `config.toml.bak-raguin-*` に取ります）／ agy：`agy mcp add`（`~/.gemini/config/mcp_config.json`。同じく写しを取ります） |
| 指示の塊 | `~/.claude/CLAUDE.md`・`~/.codex/AGENTS.md`・`~/.gemini/GEMINI.md`（agy が全体の指示として読む。Gemini CLI も読む）の末尾に、`<!-- raguin:<名前> start -->` 〜 `end` で囲んだ 3 行。印の外は触りません |
| 自動更新 | Vault の `.git/hooks/post-commit`・`post-merge` に印で囲んだ 1 行（既存のフックは壊しません）、`~/.config/raguin/refresh-<名前>.sh` |
| 記録 | `~/.config/raguin/<名前>.json` |

```bash
npx raguin uninstall --name notes                 # 上の全部を戻す（索引は残す）
npx raguin uninstall --name notes --purge-index   # 索引も消す
```

qmd 本体と埋め込みのモデル（`~/.cache/qmd/models`）は、ほかでも使うので残します。消すなら `npm uninstall -g @tobilu/qmd`・`rm -rf ~/.cache/qmd/models`。

## 必要なメモリと速さ（実測）

GPU は無くても動きます（CPU だけでも、Metal・Vulkan・CUDA があれば使います）。埋め込みのモデルは gemma（見本のメモ 1,000 本、1 本約 400 字）：

| PC | 1,000 本の埋め込み | そのときの最大メモリ | 検索 1 回（MCP、温まったあと） |
|---|---|---|---|
| Mac（Apple M5、Metal） | 13 秒（短い文書 1,000 件） | 1.3GB | 0.02〜0.05 秒 |
| Windows（i9-13900H、内蔵 Iris Xe を Vulkan で） | 3 分 6 秒 | 1.4GB | 0.07〜0.12 秒 |
| Windows（同じ PC、CPU だけ） | 8 分 34 秒 | 0.4GB | 0.06〜0.13 秒 |

- 埋め込みのモデルを qwen にすると、日本語ではよく当たりますが重くなります。Windows（同じ PC、CPU だけ）で gemma と比べた結果：

  | | qwen | gemma |
  |---|---|---|
  | 初めの索引づくり（1,000 本・1 本約 400 字） | 27 分・最大 1.4GB | 6 分 38 秒・最大 0.4GB |
  | 初めの索引づくり（230 本・1 本約 3,700 字） | 約 71 分・最大 1.5GB | 15 分・最大 0.5GB |
  | ノートを 1 本直して commit したあとの更新（約 3,800 字） | 28 秒 | 12 秒 |
  | 検索（MCP）1 回目／2 回目以降 | 2.1 秒／0.14〜0.22 秒 | 1.75 秒／0.05 秒 |
  | MCP のサーバーの常駐のメモリ（会話ごとに 1 つ） | 1.34GB | 0.35GB |

  メモリが 16GB で GPU の無い PC では `--model gemma` を勧めます。qwen を使うなら、同時に開く会話を少なくしてください（Mac〈M5、Metal〉では qwen で 1,000 件 47 秒・最大 2.6GB）
- 内蔵 GPU の Windows では、MCP のサーバーの 1 回目の検索が Vulkan で 9.4 秒・CPU だけで 2.3 秒、常駐のメモリが 1.1GB・0.35GB でした。`--mcp-cpu` を勧めます
- 索引づくりは一度だけで、あとは変わったノートだけを埋め込み直します（ノート 1 本で数秒）
- Windows の RTX 2050 は CUDA 版が読み込めず、CPU に戻りました（CUDA のランタイムが無いと見られます）

## 気をつけること

- **引いたメモの抜粋は、AI のサービス（Anthropic・OpenAI）に送られます。** 検索そのものは手元で動きますが、AI が答えるためにメモの一部を読むからです。送りたくないメモは `--exclude` で外してください
- メモは古くなります。指示には「コードや作業記録と食い違ったら、そちらも確かめる」と書いてあります
- `qmd vsearch` や、引数が 1 行の `qmd query` を手で使うと、問いを書き換えるモデル（qmd-query-expansion 1.7B、約 1.3GB）が自動で落ちます。RAGuin の指示どおり（語と文を分けて渡す・rerank:false）なら落ちません
- 再ランク（Qwen3-Reranker）は既定で使いません。記事の実験では当たりがほとんど変わらず、1 回 13〜15 秒かかったためです

## 比べてみる（raguin-bench）

記事の実験を、自分のメモと公開データ（JaCWIR）で回せます。Python 3.11 以上と [uv](https://docs.astral.sh/uv/) が要ります。

```bash
cd bench
# 1. 問いの元にしてよいノートを notes.txt に書き（Vault からの相対パスを 1 行に 1 つ）、AI に問いを作らせる
uv run raguin-bench questions --vault ~/MyVault --notes notes.txt --model claude:sonnet --out q.json
# 2. grep に使う語を、ノートを見ていない AI に作らせる
uv run raguin-bench keywords q.json --model claude:haiku
# 3. grep・BM25・ベクトル・ハイブリッドで、正解が 5 位以内に入るかを比べる
uv run raguin-bench search q.json --index notes --grep-root ~/MyVault --exclude ".obsidian/**" "Private/**"
# 規模を変えて比べる（JaCWIR を落として 1 千〜10 万件を切り出し、索引を作る）
uv run raguin-bench jacwir-prep --out ~/data/jacwir --sizes 1000 10000 100000
uv run raguin-bench jacwir-index --root ~/data/jacwir/n10000 --name jacwir10000 --model qwen
# Claude Code に仕事を頼む形で、メモなし・RAG・メモの grep を比べる
uv run raguin-bench agent tasks.json --notes ~/MyVault --index notes
```

問いを作るのと grep の語を作るのに `claude -p`・`codex exec` を使います（サブスクリプションの枠で動き、API キーは要りません）。トークンは Qwen3 のトークナイザーで数えた近似です。

## 試験

```bash
npm test                              # 外部のコマンドを呼ばない単体の試験
bash test/integration.sh qwen ja      # 仮の HOME と見本の Vault で、setup → 検索 → 自動更新 → uninstall を通す（Windows は Git Bash で。USERPROFILE も仮のフォルダにします）
bash test/integration.sh gemma ja --mcp-cpu
```

## 使っているもの と ライセンス

RAGuin のコードは MIT です。次のものはこのリポジトリに入れておらず、使うときに各自の環境に入ります。

| もの | ライセンス・条件 |
|---|---|
| [qmd](https://github.com/tobi/qmd)（`@tobilu/qmd`） | MIT |
| [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF) | Apache-2.0 |
| [embeddinggemma-300M](https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF) | [Gemma Terms of Use](https://ai.google.dev/gemma/terms)（禁止用途の方針を含む） |
| [JaCWIR](https://huggingface.co/datasets/hotchpotch/JaCWIR)（raguin-bench のみ） | 研究・非商用での情報検索の評価用。質問は OpenAI の利用規約に従い、記事の題名と概要の著作権は各 Web ページの作者にあります。データと質問の文は再配布しないでください |

---

## English summary

RAGuin is a setup tool that wires [qmd](https://github.com/tobi/qmd) (local Markdown search, MIT) into your Obsidian vault and into Claude Code, Codex and Antigravity (agy) over MCP. qmd does the indexing and search; RAGuin writes its config, registers it with each agent, adds a short "when to look up" instruction, keeps the index fresh with git hooks, and undoes all of it.

```bash
npx raguin setup                     # asks for the vault, folders to exclude, and shows every change before writing
npx raguin doctor                    # check the index, MCP registration, instructions and hooks
npx raguin uninstall --name <name> [--purge-index]   # undo everything
```

- Adds ~480 tokens per session (MCP instructions + a 3-line block in `~/.claude/CLAUDE.md` / `~/.codex/AGENTS.md` / `~/.gemini/GEMINI.md`); a lookup returns the top 5 snippets (~1,000 tokens)
- Keeps the index fresh with git `post-commit` / `post-merge` hooks in the vault (only changed notes are re-embedded)
- Search runs locally, but snippets the agent reads are sent to the AI provider. Exclude private folders with `--exclude`
- Default embedding model is Qwen3-Embedding-0.6B (best on Japanese notes in our tests); use `--model gemma` for a lighter one
- `bench/` contains the experiments behind [the article (Japanese)](https://qiita.com/haruto-kamijo/items/fc7982b3ec04f2c5f1da) (grep vs BM25 vs vector vs hybrid, scaling on JaCWIR, and agent runs)

- On PCs with an integrated GPU (tested on Windows), `--mcp-cpu` makes the first lookup faster (9.4 s → 2.3 s) and the resident memory smaller (1.1 GB → 0.35 GB)

Requires Node.js 22+ (and Git for Windows on Windows). Tested on macOS and Windows 11. MIT License.
