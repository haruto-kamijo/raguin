// 印で囲んだ塊を、ファイルに足す・外す（指示の追記と git のフックで使う）。
// 印の外は触らない。同じ名前の塊がもうあれば置き換える（何度 setup しても増えない）
const marks = (name, style) =>
  style === "sh"
    ? [`# >>> raguin:${name} >>>`, `# <<< raguin:${name} <<<`]
    : [`<!-- raguin:${name} start -->`, `<!-- raguin:${name} end -->`];

export function upsertBlock(text, name, body, style = "md") {
  const [a, b] = marks(name, style);
  const block = `${a}\n${body.trimEnd()}\n${b}`;
  const re = new RegExp(`${escape(a)}[\\s\\S]*?${escape(b)}`);
  if (re.test(text)) return text.replace(re, block);
  const sep = text === "" ? "" : text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return text + sep + block + "\n";
}

export function removeBlock(text, name, style = "md") {
  const [a, b] = marks(name, style);
  const re = new RegExp(`\\n*${escape(a)}[\\s\\S]*?${escape(b)}\\n?`);
  const out = text.replace(re, "\n");
  return out.replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n");
}

export const hasBlock = (text, name, style = "md") => text.includes(marks(name, style)[0]);

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
