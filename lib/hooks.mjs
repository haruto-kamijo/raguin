// Vault の git のフック（commit・pull のあと）から、裏で索引を新しくする
import { chmodSync, existsSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { hasBlock, removeBlock, upsertBlock } from "./blocks.mjs";
import { paths, readText, run, WIN, writeText } from "./util.mjs";

export const HOOKS = ["post-commit", "post-merge"];

export const refreshScript = (name) => join(paths.raguinDir(), `refresh-${name}.sh`);
export const refreshLog = (name) => join(paths.qmdCacheDir(), `raguin-${name}.log`);

export function hooksDir(vault) {
  if (!run("git", ["-C", vault, "rev-parse", "--git-dir"]).ok) return null;
  const custom = run("git", ["-C", vault, "config", "core.hooksPath"]).out;
  if (custom) return isAbsolute(custom) ? custom : join(vault, custom);
  const gitDir = run("git", ["-C", vault, "rev-parse", "--absolute-git-dir"]).out;
  return join(gitDir, "hooks");
}

export function writeRefreshScript(name, env = []) {
  const lock = join(paths.qmdCacheDir(), `raguin-${name}.lock`);
  // GUI のアプリ（Obsidian Git など）から呼ばれても qmd が見つかるように、今の qmd の場所を PATH に足す
  // Windows（PowerShell から実行）では sh が PATH に無いことが多いので where で探し、Git Bash の書き方（/c/...）に直す
  const binDir = (cmd) =>
    WIN
      ? (run("where", [cmd]).out.split(/\r?\n/)[0] || "").replace(/\\[^\\]*$/, "").replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replaceAll("\\", "/")
      : run("sh", ["-c", `command -v ${cmd}`]).out.replace(new RegExp(`/${cmd}$`), "");
  const qmdBin = binDir("qmd");
  const nodeBin = binDir("node");
  const s = `#!/bin/sh
# raguin が作った。Vault の commit・pull のあとに、qmd の索引「${name}」を裏で新しくする（変わったノートだけ）
export PATH="${[qmdBin, nodeBin].filter(Boolean).join(":")}:$PATH"${env.map((e) => `\nexport ${e}`).join("")}
LOCK="${lock}"
LOG="${refreshLog(name)}"
(
  # 重ねて走らせない。走っている間に来た分は、終わったあとに 1 回だけやり直す
  if ! mkdir "$LOCK" 2>/dev/null; then touch "$LOCK.again" 2>/dev/null; exit 0; fi
  trap 'rmdir "$LOCK"' EXIT
  while :; do
    rm -f "$LOCK.again"
    { date '+%F %T'; qmd --index ${name} update 2>&1 | grep -E 'Indexed|rror'; qmd --index ${name} embed --timeout 0 2>&1 | tr '\\r' '\\n' | grep -E 'Done|rror'; } >> "$LOG"
    [ -e "$LOCK.again" ] || break
  done
  tail -n 300 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
) </dev/null >/dev/null 2>&1 &
`;
  writeText(refreshScript(name), s);
  chmodSync(refreshScript(name), 0o755);
}

// 既存のフックがあれば、印で囲んだ行を足すだけにする（ほかのフックを壊さない）
export function installHooks(vault, name) {
  const dir = hooksDir(vault);
  if (!dir) return [];
  const done = [];
  for (const h of HOOKS) {
    const p = join(dir, h);
    let text = readText(p);
    if (!text) text = "#!/bin/sh\n";
    text = upsertBlock(text, name, `"${refreshScript(name)}"`, "sh");
    writeText(p, text);
    chmodSync(p, 0o755);
    done.push(p);
  }
  return done;
}

export function removeHooks(hookPaths, name) {
  const removed = [];
  for (const p of hookPaths || []) {
    const text = readText(p);
    if (!hasBlock(text, name, "sh")) continue;
    const rest = removeBlock(text, name, "sh");
    // 自分が作ったフック（中身がシバンだけになる）なら消す
    if (rest.replace("#!/bin/sh", "").trim() === "") rmSync(p, { force: true });
    else writeText(p, rest);
    removed.push(p);
  }
  return removed;
}

export const hooksInstalled = (hookPaths, name) => (hookPaths || []).filter((p) => existsSync(p) && hasBlock(readText(p), name, "sh"));
