// setup でしたことを ~/.config/raguin/<名前>.json に残す（uninstall と doctor が読む）
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { paths, writeText } from "./util.mjs";

export const statePath = (name) => join(paths.raguinDir(), `${name}.json`);
export const loadState = (name) => (existsSync(statePath(name)) ? JSON.parse(readFileSync(statePath(name), "utf8")) : null);
export const saveState = (name, s) => writeText(statePath(name), JSON.stringify({ ...s, updatedAt: new Date().toISOString() }, null, 2) + "\n");
export const deleteState = (name) => rmSync(statePath(name), { force: true });
export const listStates = () =>
  existsSync(paths.raguinDir()) ? readdirSync(paths.raguinDir()).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
