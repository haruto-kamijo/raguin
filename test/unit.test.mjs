// 外部のコマンド（claude・codex・qmd）を呼ばない試験。HOME を仮のフォルダにして、本物の設定には触らない
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const HOME = mkdtempSync(join(tmpdir(), "raguin-test-"));
process.env.HOME = HOME;
process.env.CODEX_HOME = join(HOME, ".codex");
delete process.env.XDG_CACHE_HOME;
delete process.env.QMD_CONFIG_DIR;

const { upsertBlock, removeBlock, hasBlock } = await import("../lib/blocks.mjs");
const { parse } = await import("../lib/args.mjs");
const { instructions, writeInstructions, removeInstructions, hasInstructions } = await import("../lib/agents.mjs");
const { installHooks, removeHooks, writeRefreshScript, refreshScript, hooksDir } = await import("../lib/hooks.mjs");
const { writeConfig, configPath, MODELS, gpuEnv } = await import("../lib/qmd.mjs");
const { saveState, loadState, deleteState, listStates } = await import("../lib/state.mjs");

test("印の塊：足す・置き換える・外す（印の外は残る）", () => {
  const orig = "# 自分の指示\n- 既存の行\n";
  const a = upsertBlock(orig, "notes", "- A");
  assert.ok(a.startsWith(orig));
  assert.ok(hasBlock(a, "notes"));
  const b = upsertBlock(a, "notes", "- B");
  assert.equal((b.match(/raguin:notes start/g) || []).length, 1, "同じ名前は 1 つだけ");
  assert.ok(b.includes("- B") && !b.includes("- A"));
  assert.equal(removeBlock(b, "notes"), orig);
  assert.equal(removeBlock(upsertBlock("", "notes", "- A"), "notes"), "");
});

test("名前の違う塊は互いに触らない", () => {
  const t = upsertBlock(upsertBlock("", "a", "- A"), "b", "- B");
  const r = removeBlock(t, "a");
  assert.ok(!r.includes("- A") && r.includes("- B"));
});

test("引数", () => {
  const { cmd, o } = parse(["setup", "--vault", "~/v", "--exclude", "Private, Journal/**", "--no-codex", "-y"]);
  assert.equal(cmd, "setup");
  assert.deepEqual(o.exclude, ["Private", "Journal/**"]);
  assert.equal(o.codex, false);
  assert.equal(o.yes, true);
  assert.throws(() => parse(["setup", "--nope"]));
});

test("指示：Claude と Codex のファイルに足して外す。元の中身は残る", () => {
  const claudeMd = join(HOME, ".claude", "CLAUDE.md");
  execFileSync("mkdir", ["-p", join(HOME, ".claude")]);
  writeFileSync(claudeMd, "# もとからある指示\n");
  const body = instructions("notes", { lang: "ja", label: "MyVault" });
  assert.ok(body.includes("MCP `notes`") && body.includes("MyVault"));
  writeInstructions("claude", "notes", body);
  writeInstructions("codex", "notes", instructions("notes", { lang: "en" }));
  assert.ok(hasInstructions("claude", "notes") && hasInstructions("codex", "notes"));
  assert.ok(readFileSync(join(HOME, ".codex", "AGENTS.md"), "utf8").includes("search MCP `notes`"));
  assert.ok(removeInstructions("claude", "notes"));
  assert.equal(readFileSync(claudeMd, "utf8"), "# もとからある指示\n");
  assert.equal(removeInstructions("claude", "notes"), false, "2 回目は何もしない");
});

test("git のフック：既存のフックは壊さず、自分が作ったフックは消す", () => {
  const vault = mkdtempSync(join(tmpdir(), "raguin-vault-"));
  execFileSync("git", ["init", "-q", vault]);
  const dir = hooksDir(vault);
  writeFileSync(join(dir, "post-commit"), "#!/bin/sh\necho mine\n");
  writeRefreshScript("notes");
  assert.ok(existsSync(refreshScript("notes")));
  const hooks = installHooks(vault, "notes");
  assert.equal(hooks.length, 2);
  installHooks(vault, "notes"); // 2 回目でも増えない
  const pc = readFileSync(join(dir, "post-commit"), "utf8");
  assert.ok(pc.includes("echo mine") && (pc.match(/raguin:notes/g) || []).length === 2);
  removeHooks(hooks, "notes");
  assert.equal(readFileSync(join(dir, "post-commit"), "utf8").trim(), "#!/bin/sh\necho mine");
  assert.ok(!existsSync(join(dir, "post-merge")), "自分が作ったフックは消える");
});

test("git でない Vault ではフックを入れない", () => {
  const plain = mkdtempSync(join(tmpdir(), "raguin-plain-"));
  assert.equal(hooksDir(plain), null);
  assert.deepEqual(installHooks(plain, "notes"), []);
});

test("qmd の設定と記録", () => {
  writeConfig({ name: "notes", vault: "/tmp/v x", model: "qwen", excludes: [".obsidian/**", "Private/**"] });
  const y = readFileSync(configPath("notes"), "utf8");
  assert.ok(y.includes('path: "/tmp/v x"') && y.includes('- "Private/**"') && y.includes(MODELS.qwen));
  saveState("notes", { name: "notes", agents: [] });
  assert.equal(loadState("notes").name, "notes");
  assert.deepEqual(listStates(), ["notes"]);
  deleteState("notes");
  assert.deepEqual(listStates(), []);
});

test("GPU の指定を qmd の環境変数に直す", () => {
  assert.deepEqual(gpuEnv("auto"), []);
  assert.deepEqual(gpuEnv("cpu"), ["QMD_FORCE_CPU=1"]);
  assert.deepEqual(gpuEnv("cuda"), ["QMD_LLAMA_GPU=cuda"]);
  writeRefreshScript("gpu", gpuEnv("cuda"));
  assert.ok(readFileSync(refreshScript("gpu"), "utf8").includes("export QMD_LLAMA_GPU=cuda"));
});
