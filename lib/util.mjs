// 共通の小道具：場所・コマンドの実行・問いかけ・表示
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";

export const home = () => process.env.HOME || homedir();
export const paths = {
  raguinDir: () => join(home(), ".config", "raguin"),
  qmdConfigDir: () => process.env.QMD_CONFIG_DIR || join(home(), ".config", "qmd"),
  qmdCacheDir: () => join(process.env.XDG_CACHE_HOME || join(home(), ".cache"), "qmd"),
  claudeMd: () => join(home(), ".claude", "CLAUDE.md"),
  codexHome: () => process.env.CODEX_HOME || join(home(), ".codex"),
  codexAgentsMd: () => join(paths.codexHome(), "AGENTS.md"),
  codexConfig: () => join(paths.codexHome(), "config.toml"),
  // Antigravity（agy）は ~/.gemini/GEMINI.md・~/.gemini/config/GEMINI.md・~/.gemini/config/AGENTS.md を全体の指示として読む（2026-12-02 に確かめた）。
  // Gemini CLI も読む ~/.gemini/GEMINI.md に書く
  geminiMd: () => join(home(), ".gemini", "GEMINI.md"),
  agyMcpConfig: () => join(home(), ".gemini", "config", "mcp_config.json"),
};

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: opts.inherit ? "inherit" : "pipe", cwd: opts.cwd, env: opts.env || process.env });
  return { ok: r.status === 0, code: r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim(), missing: r.error?.code === "ENOENT" };
}

export const has = (cmd) => !run(cmd, ["--version"]).missing;

export function readText(p) {
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

export function writeText(p, s) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, s);
}

export function backup(p) {
  if (!existsSync(p)) return null;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const b = `${p}.bak-raguin-${stamp}`;
  writeFileSync(b, readFileSync(p));
  return b;
}

const ja = (process.env.LANG || "").startsWith("ja");
export const t = (jaText, enText) => (ja ? jaText : enText);
export const say = (s = "") => process.stdout.write(s + "\n");
export const step = (s) => say(`\n▶ ${s}`);
export const ok = (s) => say(`  ✓ ${s}`);
export const warn = (s) => say(`  ⚠ ${s}`);

export async function ask(question, def = "") {
  if (!process.stdin.isTTY) return def;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question(`  ${question}${def ? ` [${def}]` : ""}: `)).trim();
  rl.close();
  return a || def;
}

export async function confirm(question, opts) {
  if (opts.yes) return true;
  if (!process.stdin.isTTY) return false;
  const a = (await ask(`${question} (y/N)`)).toLowerCase();
  return a === "y" || a === "yes";
}
