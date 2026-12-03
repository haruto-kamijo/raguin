import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { AGENTS, hasInstructions, instructions, previewInstructions, removeInstructions, writeInstructions } from "./agents.mjs";
import { hooksDir, hooksInstalled, installHooks, refreshLog, refreshScript, removeHooks, writeRefreshScript } from "./hooks.mjs";
import { configExists, configPath, DEFAULT_EXCLUDES, envWith, gpuEnv, GPUS, indexSizeMB, MODELS, qmd, removeIndex, status, writeConfig } from "./qmd.mjs";
import { deleteState, listStates, loadState, saveState } from "./state.mjs";
import { ask, confirm, has, ok, readText, run, say, step, t, warn } from "./util.mjs";

const expand = (p) => resolve(p.replace(/^~(?=$|\/)/, process.env.HOME || ""));

function topFolders(vault) {
  return readdirSync(vault, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name);
}

function countMd(dir, limit = 100000) {
  let n = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (n > limit || e.name.startsWith(".") || e.name === "node_modules") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) n++;
    }
  };
  walk(dir);
  return n;
}

export async function setup(o) {
  say(t("RAGuin：Obsidian の Vault を手元の RAG にして、AI エージェントが必要なときだけ引けるようにします", "RAGuin: turn your Obsidian vault into a local RAG that AI agents look up only when needed"));

  step(t("必要なもの", "Requirements"));
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) return warn(t(`Node 22 以上が要ります（今は ${process.versions.node}）`, `Node 22+ is required (found ${process.versions.node})`));
  ok(`Node ${process.versions.node}`);
  if (!has("qmd")) {
    warn(t("qmd が入っていません（手元で動く Markdown の検索。MIT）", "qmd is not installed (local Markdown search, MIT)"));
    if (!(await confirm(t("npm install -g @tobilu/qmd を実行しますか", "Run npm install -g @tobilu/qmd?"), o))) return say(t("中止しました", "Aborted"));
    if (!run("npm", ["install", "-g", "@tobilu/qmd"], { inherit: true }).ok) return warn(t("qmd を入れられませんでした", "Failed to install qmd"));
  }
  ok(`qmd ${run("qmd", ["--version"]).out.split(/\s/)[1] || ""}`);

  step(t("Vault", "Vault"));
  const vault = expand(o.vault || (await ask(t("Vault のフォルダ", "Path to your vault"))));
  if (!vault || !existsSync(vault) || !statSync(vault).isDirectory()) return warn(t(`フォルダがありません：${vault}`, `Not a folder: ${vault}`));
  const nMd = countMd(vault);
  ok(t(`${vault}（Markdown ${nMd} 本）`, `${vault} (${nMd} Markdown files)`));

  const name = o.name || (await ask(t("名前（MCP の名前と索引の名前。英小文字・数字・ハイフン）", "Name (used for the MCP server and the index; a-z, 0-9, -)"), basename(vault).toLowerCase().replace(/[^a-z0-9-]/g, "") || "vault"));
  if (!/^[a-z0-9-]+$/.test(name)) return warn(t("名前は英小文字・数字・ハイフンだけにしてください", "Use only a-z, 0-9 and -"));
  const prev = loadState(name);
  if (configExists(name) && !prev && !o.force) return warn(t(`${configPath(name)} がすでにあります（raguin が作ったものではありません）。別の名前にするか --force`, `${configPath(name)} already exists and was not created by raguin. Pick another name or use --force`));

  step(t("索引に入れないフォルダ", "Folders to exclude"));
  const asGlob = (s) => (s.includes("*") ? s : `${s.replace(/\/$/, "")}/**`);
  let excludes = [...DEFAULT_EXCLUDES, ...(prev?.excludes || []).filter((e) => !DEFAULT_EXCLUDES.includes(e)), ...(o.exclude || []).map(asGlob)];
  if (!o.exclude && process.stdin.isTTY && !o.yes) {
    const folders = topFolders(vault);
    say(t("  Vault の直下のフォルダ：", "  Top-level folders:"));
    for (const f of folders) say(`    - ${f}（${countMd(join(vault, f))}）`);
    const extra = await ask(t("AI に読ませたくないフォルダ（カンマ区切り。個人的なメモ・秘密など）", "Folders the AI must not read (comma separated: private notes, secrets, ...)"), "");
    excludes.push(...extra.split(",").map((s) => s.trim()).filter(Boolean).map(asGlob));
  }
  excludes = [...new Set(excludes)];
  for (const e of excludes) ok(e);

  const model = o.model || prev?.model || "qwen";
  const gpu = o.gpu || prev?.gpu || "auto";
  if (!GPUS.includes(gpu)) return warn(t(`--gpu は ${GPUS.join("・")} のどれかにしてください`, `--gpu must be one of ${GPUS.join(", ")}`));
  const genv = gpuEnv(gpu);
  // 既定は「入っているもの全部」。前回の記録で選んだものがあればそれに従う（前回どこにも登録しなかったときは引き継がない）
  const agents = Object.keys(AGENTS).filter((a) => (o[a] ?? (prev?.agents?.length ? prev.agents.includes(a) : has(AGENTS[a].cli))) && has(AGENTS[a].cli));
  // MCP のサーバーを CPU だけで動かすか。内蔵 GPU の PC（Windows で確かめた）では、1 回目の検索が速く（9.4 秒→2.3 秒）常駐のメモリも少ない（1.1GB→0.35GB）。
  // 索引づくり（フックの更新）は GPU のまま
  let mcpCpu = o.mcpCpu ?? prev?.mcpCpu;
  if (mcpCpu === undefined && process.platform === "win32" && process.stdin.isTTY && !o.yes)
    mcpCpu = await confirm(t("MCP のサーバーを CPU だけで動かしますか（内蔵 GPU の PC では、1 回目の検索が速く、常駐のメモリも少なくなります）", "Run the MCP server on CPU only? (faster first query and less memory on PCs with integrated GPUs)"), o);
  mcpCpu = Boolean(mcpCpu);
  const lang = o.lang || prev?.lang || ((process.env.LANG || "").startsWith("ja") ? "ja" : "en");

  step(t("qmd の設定と索引", "qmd config and index"));
  writeConfig({ name, vault, model, excludes, context: o.context });
  ok(configPath(name));
  if (!o.noIndex) {
    say(t(`  埋め込みのモデル：${model}、GPU：${gpu}（初回は数百 MB〜1GB ほど落とします）`, `  Embedding model: ${model}, GPU: ${gpu} (first run downloads a few hundred MB to ~1GB)`));
    if (!qmd(name, ["update"], { inherit: true }).ok) return warn(t("qmd update に失敗しました", "qmd update failed"));
    if (!qmd(name, ["embed", "--timeout", "0"], { inherit: true, env: envWith(genv) }).ok) return warn(t("qmd embed に失敗しました", "qmd embed failed"));
    const s = status(name);
    ok(t(`索引：${s?.docs ?? "?"} 本、${indexSizeMB(name)}MB`, `Index: ${s?.docs ?? "?"} docs, ${indexSizeMB(name)}MB`));
  }

  const state = { name, vault, model, gpu, excludes, lang, mcpCpu, agents: [], instructions: {}, hooks: [], createdAt: prev?.createdAt || new Date().toISOString() };

  step(t("AI エージェントに MCP を登録", "Register the MCP server"));
  if (!agents.length) warn(t("claude・codex・agy のどれも見つかりません。MCP の登録を飛ばします", "None of claude, codex, agy found; skipping"));
  for (const a of agents) {
    const ag = AGENTS[a];
    if (ag.get(name).ok) ag.remove(name); // 同じ名前の登録は入れ直す（qmd の引数を最新にする）
    const r = ag.add(name, mcpCpu ? ["QMD_FORCE_CPU=1"] : genv);
    if (r.ok) (state.agents.push(a), ok(`${ag.label}：${name}${mcpCpu ? t("（CPU だけ）", " (CPU only)") : ""}`));
    else warn(`${ag.label}：${r.err || r.out}`);
  }

  step(t("いつ引くかの指示", "Instructions on when to look things up"));
  if (o.noInstructions) say(t("  飛ばしました（--no-instructions）", "  Skipped (--no-instructions)"));
  for (const a of o.noInstructions ? [] : state.agents) {
    const body = instructions(name, { lang, label: o.label || basename(vault) });
    const pv = previewInstructions(a, name, body);
    say(t(`  ${pv.path} に次の塊を足します（印の外は触りません）：`, `  Adding this block to ${pv.path} (nothing outside the markers changes):`));
    say(body.split("\n").map((l) => `    | ${l}`).join("\n"));
    if (await confirm(t("足しますか", "Add it?"), o)) (state.instructions[a] = writeInstructions(a, name, body), ok(pv.path));
    else warn(t("足しませんでした。あとで足すなら raguin setup をもう一度", "Not added. Run raguin setup again to add it later"));
  }

  step(t("メモが変わったら索引を新しくする", "Keep the index fresh"));
  const hd = hooksDir(vault);
  if (o.noHooks) say(t("  飛ばしました（--no-hooks）", "  Skipped (--no-hooks)"));
  else if (!hd) say(t("  Vault が git の管理下に無いので、フックは入れません。新しくするときは raguin refresh を実行してください", "  The vault is not a git repository, so no hook. Run raguin refresh to update the index"));
  else {
    say(t(`  ${hd} の post-commit・post-merge から、裏で qmd を回します（ノート 1 本で数秒）`, `  post-commit / post-merge in ${hd} will refresh the index in the background (a few seconds per note)`));
    if (await confirm(t("入れますか", "Install the hooks?"), o)) {
      writeRefreshScript(name, genv);
      state.hooks = installHooks(vault, name);
      for (const h of state.hooks) ok(h);
    }
  }

  saveState(name, state);
  step(t("できました", "Done"));
  say(t(`  確かめる：raguin doctor --name ${name}\n  戻す　　：raguin uninstall --name ${name}`, `  Check: raguin doctor --name ${name}\n  Undo : raguin uninstall --name ${name}`));
  say(t("  AI エージェントは、新しく開いた会話から使えます", "  Start a new agent session to use it"));
}

export async function uninstall(o) {
  const name = o.name || listStates()[0];
  const s = name && loadState(name);
  if (!s) return warn(t(`raguin の記録がありません（${name || "名前なし"}）。raguin list で確かめてください`, `No raguin record for "${name}". See raguin list`));
  say(t(`「${name}」を戻します：MCP の登録・指示の塊・git のフック・qmd の設定${o.purgeIndex ? "・索引" : ""}`, `Removing "${name}": MCP registration, instruction blocks, git hooks, qmd config${o.purgeIndex ? ", index" : ""}`));
  if (!(await confirm(t("続けますか", "Continue?"), o))) return say(t("中止しました", "Aborted"));
  for (const a of Object.keys(AGENTS)) {
    if (has(AGENTS[a].cli) && AGENTS[a].get(name).ok) AGENTS[a].remove(name).ok ? ok(`${AGENTS[a].label}：MCP`) : warn(`${AGENTS[a].label}：MCP`);
    if (removeInstructions(a, name)) ok(AGENTS[a].instructionsPath());
  }
  for (const h of removeHooks(s.hooks, name)) ok(h);
  rmSync(refreshScript(name), { force: true });
  // qmd が設定の横に作る付属のファイルと、自動更新の記録も消す
  for (const p of [configPath(name), `${configPath(name)}.lock.sqlite`, `${configPath(name)}.pending-rename.json`, refreshLog(name)]) rmSync(p, { force: true });
  ok(configPath(name));
  if (o.purgeIndex) (removeIndex(name), ok(t("索引", "index")));
  else say(t(`  索引（約 ${indexSizeMB(name)}MB）は残しました。消すなら --purge-index`, `  Index (~${indexSizeMB(name)}MB) kept. Use --purge-index to delete it`));
  deleteState(name);
  say(t("戻しました。モデル（~/.cache/qmd/models）と qmd 本体は、ほかでも使うので残します", "Done. Models (~/.cache/qmd/models) and qmd itself are kept"));
}

export function doctor(o) {
  const names = o.name ? [o.name] : listStates();
  if (!names.length) return warn(t("raguin で入れたものがありません", "Nothing installed by raguin"));
  let bad = 0;
  const check = (cond, msg, hint) => (cond ? ok(msg) : (bad++, warn(hint ? `${msg} — ${hint}` : msg)));
  check(has("qmd"), `qmd ${run("qmd", ["--version"]).out.split(/\s/)[1] || t("（無い）", "(missing)")}`, "npm install -g @tobilu/qmd");
  for (const name of names) {
    const s = loadState(name);
    step(name);
    if (!s) { warn(t("記録がありません", "No record")); bad++; continue; }
    check(existsSync(s.vault), `Vault：${s.vault}`);
    say(t(`  埋め込み：${s.model}、GPU：${s.gpu || "auto"}${s.mcpCpu ? "（MCP は CPU だけ）" : ""}`, `  Embedding: ${s.model}, GPU: ${s.gpu || "auto"}${s.mcpCpu ? " (MCP on CPU only)" : ""}`));
    check(configExists(name), configPath(name));
    const st = status(name);
    check(st && Number(st.docs) > 0, t(`索引：${st?.docs ?? 0} 本、ベクトル ${st?.vectors ?? 0}、${indexSizeMB(name)}MB、更新 ${st?.updated ?? "?"}`, `Index: ${st?.docs ?? 0} docs, ${st?.vectors ?? 0} vectors, ${indexSizeMB(name)}MB, updated ${st?.updated ?? "?"}`), `raguin refresh --name ${name}`);
    for (const a of s.agents) {
      check(AGENTS[a].get(name).ok, `${AGENTS[a].label}：MCP ${name}`, `raguin setup --name ${name}`);
      if (s.instructions[a]) check(hasInstructions(a, name), `${AGENTS[a].label}：${AGENTS[a].instructionsPath()}`);
    }
    if (s.hooks.length) {
      check(hooksInstalled(s.hooks, name).length === s.hooks.length, t(`git のフック：${s.hooks.length} 個`, `git hooks: ${s.hooks.length}`));
      const log = readText(refreshLog(name)).trim().split("\n").slice(-2).join(" / ");
      say(t(`  最後の自動更新：${log || "まだ無い"}`, `  Last auto refresh: ${log || "none yet"}`));
    }
  }
  say(bad ? t(`\n${bad} 個の問題があります`, `\n${bad} problem(s)`) : t("\n問題はありません", "\nAll good"));
  process.exitCode = bad ? 1 : 0;
}

export function refresh(o) {
  const names = o.name ? [o.name] : listStates();
  for (const name of names) {
    step(name);
    const s = loadState(name);
    qmd(name, ["update"], { inherit: true });
    qmd(name, ["embed", "--timeout", "0"], { inherit: true, env: envWith(gpuEnv(s?.gpu || "auto")) });
  }
}

export function list() {
  const names = listStates();
  if (!names.length) return say(t("raguin で入れたものはありません", "Nothing installed by raguin"));
  for (const n of names) {
    const s = loadState(n);
    say(`${n}\t${s.vault}\t${s.model}\t${s.agents.join(",")}`);
  }
}

export { MODELS };
