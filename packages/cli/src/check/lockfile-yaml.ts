export interface YamlNode {
  readonly key: string;
  readonly value: string;
  readonly children: YamlNode[];
}

export const unquote = (text: string): string => {
  const quote = text.charAt(0);
  return (quote === "'" || quote === '"') && text.endsWith(quote) && text.length >= 2
    ? text.slice(1, -1)
    : text;
};

/** Splits `key: value` (the key may be quoted); returns undefined for lines that are not mappings. */
export function splitMapping(text: string): { key: string; value: string } | undefined {
  const quote = text.charAt(0);
  let end = -1;
  if (quote === "'" || quote === '"') {
    const close = text.indexOf(quote, 1);
    if (close > 0 && text.charAt(close + 1) === ':') end = close + 1;
  } else {
    const match = /:(\s|$)/.exec(text);
    if (match !== null) end = match.index;
  }
  if (end < 0) return undefined;
  return { key: unquote(text.slice(0, end)), value: unquote(text.slice(end + 1).trim()) };
}

export function parseYaml(text: string): readonly YamlNode[] {
  const roots: YamlNode[] = [];
  const stack: { indent: number; node: YamlNode }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const mapping = splitMapping(trimmed);
    if (mapping === undefined) continue;
    const indent = raw.length - raw.trimStart().length;
    while (stack.length > 0 && (stack[stack.length - 1]?.indent ?? -1) >= indent) stack.pop();
    const node: YamlNode = { ...mapping, children: [] };
    const top = stack[stack.length - 1];
    if (top === undefined) roots.push(node);
    else top.node.children.push(node);
    stack.push({ indent, node });
  }
  return roots;
}

export const child = (node: YamlNode | undefined, key: string): YamlNode | undefined =>
  node?.children.find((entry) => entry.key === key);
