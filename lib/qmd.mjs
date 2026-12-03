// qmd の設定（~/.config/qmd/<名前>.yml）を書き、索引を作る
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { paths, readText, run, writeText } from "./util.mjs";

export const MODELS = {
  qwen: "hf:Qwen/Qwen3-Embedding-0.6B-GGUF/Qwen3-Embedding-0.6B-Q8_0.gguf", // 日本語のメモでよく当たった（記事の実験 1）
  gemma: "hf:ggml-org/embeddinggemma-300M-GGUF/embeddinggemma-300M-Q8_0.gguf", // qmd の既定。軽い・速い。英語や Web 記事向き
};

// 誰の Vault でも索引に入れなくてよいもの
export const DEFAULT_EXCLUDES = [".obsidian/**", ".trash/**", ".git/**", "**/node_modules/**"];

// 使う GPU（qmd が読む環境変数に直す）。auto は qmd に任せる（Metal・Vulkan・CUDA の使えるもの、無ければ CPU）。
// GPU が壊れている・ドライバーが合わない PC では cpu、CUDA を使いたい PC では cuda（CUDA のランタイムが要る）
export const GPUS = ["auto", "cuda", "vulkan", "metal", "cpu"];
export const gpuEnv = (gpu) => (gpu === "cpu" ? ["QMD_FORCE_CPU=1"] : ["cuda", "vulkan", "metal"].includes(gpu) ? [`QMD_LLAMA_GPU=${gpu}`] : []);
export const envWith = (pairs) => ({ ...process.env, ...Object.fromEntries(pairs.map((p) => p.split("="))) });

export const configPath = (name) => join(paths.qmdConfigDir(), `${name}.yml`);

export function writeConfig({ name, vault, model, excludes, context }) {
  const q = (s) => JSON.stringify(s);
  const yml = [
    `# raguin が作った（raguin uninstall --name ${name} で消える）`,
    "collections:",
    `  ${name}:`,
    `    path: ${q(vault)}`,
    `    pattern: "**/*.md"`,
    "    ignore:",
    ...excludes.map((e) => `      - ${q(e)}`),
    "    includeByDefault: true",
    ...(context ? ["    context:", `      "/": ${q(context)}`] : []),
    "models:",
    `  embed: ${MODELS[model] || model}`,
    "",
  ].join("\n");
  writeText(configPath(name), yml);
}

export const qmd = (name, args, opts) => run("qmd", ["--index", name, ...args], opts);

// qmd status の数字を拾う（版によって書き方が変わっても落ちないように、見つからなければ null）
export function status(name) {
  const r = qmd(name, ["status"]);
  if (!r.ok) return null;
  const num = (re) => (r.out.match(re) || [])[1];
  return {
    docs: num(/Total:\s+(\d+)/),
    vectors: num(/Vectors:\s+(\d+)/),
    updated: num(/Updated:\s+(.+)/),
    embedModel: num(/Embedding:\s+(\S+)/),
  };
}

export function indexFiles(name) {
  const dir = paths.qmdCacheDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f === `${name}.sqlite` || f.startsWith(`${name}.sqlite-`)).map((f) => join(dir, f));
}

export const indexSizeMB = (name) => Math.round(indexFiles(name).reduce((s, f) => s + statSync(f).size, 0) / 2 ** 20);

export function removeIndex(name) {
  for (const f of indexFiles(name)) rmSync(f, { force: true });
}

export const configExists = (name) => existsSync(configPath(name)) && readText(configPath(name)).length > 0;
