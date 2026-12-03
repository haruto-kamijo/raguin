#!/usr/bin/env node
import { doctor, list, refresh, setup, uninstall } from "../lib/commands.mjs";
import { parse } from "../lib/args.mjs";
import { say, t } from "../lib/util.mjs";

const HELP = t(
  `RAGuin — Obsidian の Vault を手元の RAG にして、Claude Code・Codex・Antigravity が必要なときだけ引けるようにする

使い方：
  raguin setup [--vault <パス>] [--name <名前>] [--exclude "Private/**,..."] [--model qwen|gemma] [--gpu auto|cuda|vulkan|metal|cpu] [--lang ja|en]
               [--no-claude] [--no-codex] [--no-agy] [--mcp-cpu] [--no-instructions] [--no-hooks] [--no-index] [--yes]
  raguin doctor [--name <名前>]       入れたものの状態を確かめる
  raguin refresh [--name <名前>]      索引を今すぐ新しくする
  raguin uninstall [--name <名前>] [--purge-index] [--yes]   setup したことを全部戻す
  raguin list                         入れた Vault の一覧`,
  `RAGuin — turn your Obsidian vault into a local RAG that Claude Code, Codex and Antigravity look up only when needed

Usage:
  raguin setup [--vault <path>] [--name <name>] [--exclude "Private/**,..."] [--model qwen|gemma] [--gpu auto|cuda|vulkan|metal|cpu] [--lang ja|en]
               [--no-claude] [--no-codex] [--no-agy] [--mcp-cpu] [--no-instructions] [--no-hooks] [--no-index] [--yes]
  raguin doctor [--name <name>]       check what is installed
  raguin refresh [--name <name>]      update the index now
  raguin uninstall [--name <name>] [--purge-index] [--yes]   undo everything setup did
  raguin list                         list installed vaults`,
);

const COMMANDS = { setup, uninstall, doctor, refresh, list };
const { cmd, o } = parse(process.argv.slice(2));
if (!COMMANDS[cmd]) say(HELP);
else await COMMANDS[cmd](o);
