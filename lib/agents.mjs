// Claude Code と Codex に、MCP の登録と「いつ引くか」の指示を入れる・外す
import { readFileSync } from "node:fs";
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
    add: (name) => run("claude", ["mcp", "add", "-s", "user", name, "--", "qmd", "--index", name, "mcp"]),
    remove: (name) => run("claude", ["mcp", "remove", name, "-s", "user"]),
    get: (name) => run("claude", ["mcp", "get", name]),
  },
  codex: {
    label: "Codex",
    cli: "codex",
    instructionsPath: () => paths.codexAgentsMd(),
    // codex mcp add は config.toml 全体を書き直す（並び順が変わる）ので、先に写しを取る
    add: (name) => (backup(paths.codexConfig()), run("codex", ["mcp", "add", name, "--", "qmd", "--index", name, "mcp"])),
    remove: (name) => run("codex", ["mcp", "remove", name]),
    get: (name) => run("codex", ["mcp", "get", name]),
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
  writeText(p, removeBlock(text, name));
  return true;
}

export const hasInstructions = (agent, name) => hasBlock(readText(AGENTS[agent].instructionsPath()), name);
