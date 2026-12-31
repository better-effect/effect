const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\\', '\\\\'],
  ["'", "\\'"],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\u2028', '\\u2028'],
  ['\u2029', '\\u2029'],
]);

const IDENTIFIER = Object.freeze(/^[A-Za-z_$][\w$]*$/u);

export function quotedText(text: string): string {
  const escaped = /[\\'\n\r\u2028\u2029]/gu;
  return `'${text.replaceAll(escaped, (found) => ESCAPES.get(found) ?? found)}'`;
}

export function isPlainName(name: string): boolean {
  return IDENTIFIER.test(name);
}

export function propertyKey(name: string): string {
  return isPlainName(name) ? name : quotedText(name);
}
