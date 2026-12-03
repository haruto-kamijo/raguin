// コマンドの引数を読む
export function parse(argv) {
  const o = {};
  const [cmd, ...rest] = argv;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const val = () => rest[++i];
    if (a === "--vault") o.vault = val();
    else if (a === "--name") o.name = val();
    else if (a === "--exclude") o.exclude = val().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--model") o.model = val();
    else if (a === "--lang") o.lang = val();
    else if (a === "--label") o.label = val();
    else if (a === "--context") o.context = val();
    else if (a === "--claude") o.claude = true;
    else if (a === "--codex") o.codex = true;
    else if (a === "--no-claude") o.claude = false;
    else if (a === "--no-codex") o.codex = false;
    else if (a === "--agy") o.agy = true;
    else if (a === "--no-agy") o.agy = false;
    else if (a === "--no-instructions") o.noInstructions = true;
    else if (a === "--no-hooks") o.noHooks = true;
    else if (a === "--no-index") o.noIndex = true;
    else if (a === "--purge-index") o.purgeIndex = true;
    else if (a === "--mcp-cpu") o.mcpCpu = true;
    else if (a === "--gpu") o.gpu = val();
    else if (a === "--no-mcp-cpu") o.mcpCpu = false;
    else if (a === "--force") o.force = true;
    else if (a === "-y" || a === "--yes") o.yes = true;
    else throw new Error(`unknown option: ${a}`);
  }
  return { cmd, o };
}
