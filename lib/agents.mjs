// Claude Code と Codex に、MCP の登録と「いつ引くか」の指示を入れる・外す
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasBlock, removeBlock, upsertBlock } from "./blocks.mjs";
import { backup, paths, readText, run, writeText } from "./util.mjs";

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

export const AGENTS = {
  claude: {
    label: "Claude Code",
    cli: "claude",
    instructionsPath: () => paths.claudeMd(),
    // claude の -e は後ろの引数をまとめて受け取るので、-e の後に -s を置いて区切る
    add: (name, env = []) => run("claude", ["mcp", "add", ...env.flatMap((e) => ["-e", e]), "-s", "user", name, "--", "qmd", "--index", name, "mcp"]),
    remove: (name) => run("claude", ["mcp", "remove", name, "-s", "user"]),
    get: (name) => run("claude", ["mcp", "get", name]),
  },
  codex: {
    label: "Codex",
    cli: "codex",
    instructionsPath: () => paths.codexAgentsMd(),
    // codex mcp add は config.toml 全体を書き直す（並び順が変わる）ので、先に写しを取る
    add: (name, env = []) => (backup(paths.codexConfig()), run("codex", ["mcp", "add", ...env.flatMap((e) => ["--env", e]), name, "--", "qmd", "--index", name, "mcp"])),
    remove: (name) => run("codex", ["mcp", "remove", name]),
    get: (name) => run("codex", ["mcp", "get", name]),
  },
  agy: {
    label: "Antigravity (agy)",
    cli: "agy",
    instructionsPath: () => paths.geminiMd(),
    add: (name, env = []) => (backup(paths.agyMcpConfig()), run("agy", ["mcp", "add", ...env.flatMap((e) => ["-e", e]), name, "--", "qmd", "--index", name, "mcp"])),
    remove: (name) => run("agy", ["mcp", "remove", name]),
    // agy に mcp get は無いので、一覧に名前の行があるかで見る
    get: (name) => {
      const r = run("agy", ["mcp", "list"]);
      return { ...r, ok: r.ok && r.out.split("\n").some((l) => l.split(/\s+/)[0] === name) };
    },
  },
};

export function instructions(name, { lang = "ja", label } = {}) {
  const tpl = readFileSync(join(TEMPLATES, `instructions.${lang}.md`), "utf8");
  return tpl.replaceAll("{{name}}", name).replaceAll("{{label}}", label || name).trimEnd();
}

// 足したあとのファイルの中身を返す（書く前に見せるため）
export function previewInstructions(agent, name, body) {
  const p = AGENTS[agent].instructionsPath();
  return { path: p, before: readText(p), after: upsertBlock(readText(p), name, body) };
}

export function writeInstructions(agent, name, body) {
  const { path, after } = previewInstructions(agent, name, body);
  writeText(path, after);
  return path;
}

export function removeInstructions(agent, name) {
  const p = AGENTS[agent].instructionsPath();
  const text = readText(p);
  if (!hasBlock(text, name)) return false;
  const rest = removeBlock(text, name);
  if (rest.trim() === "") rmSync(p, { force: true }); // 塊だけのファイル（raguin が作った）なら消す
  else writeText(p, rest);
  return true;
}

export const hasInstructions = (agent, name) => hasBlock(readText(AGENTS[agent].instructionsPath()), name);
