import path from 'node:path';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

export const CODEX_DISCOVERY_LIMIT = 200;
export const CODEX_SKILL_PATH_LIMIT = 1024;
export const CODEX_MCP_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9_-]{1,64}$/u);
const SKILL_SUFFIX = '/SKILL.md';
const SKILLS_MARK = '<skills_instructions>';
const ROOT_LINE: Readonly<RegExp> = Object.freeze(/^- `(r\d+)` = `([^`\r\n]+)`\s*$/u);
const FILE_LINE: Readonly<RegExp> = Object.freeze(/^- [^\n]*\(file: (r\d+)\/([^\n]+)\)\s*$/u);
const FORBIDDEN_WORDS: readonly string[] = Object.freeze(['"', "'", '`', '$', '\\']);
const LAST_CONTROL = 0x1f;
const DELETE_CODE = 0x7f;
const LAST_C1 = 0x9f;
const LINE_SEPARATORS: readonly number[] = Object.freeze([0x2028, 0x2029]);

export interface PickedItems {
  readonly items: readonly string[];
  readonly dropped: number;
  readonly capped: number;
}

function limited(
  found: readonly string[],
  dropped: number,
  limit = CODEX_DISCOVERY_LIMIT,
): PickedItems {
  const sorted = [...new Set(found)].toSorted();
  return {
    items: sorted.slice(0, limit),
    dropped,
    capped: Math.max(0, sorted.length - limit),
  };
}

export function isMCPID(value: string): boolean {
  return CODEX_MCP_ID_PATTERN.test(value);
}

function serverName(entry: unknown): string | undefined {
  return isRecord(entry) ? propertyOf(entry, 'name', isString) : undefined;
}

function isOff(entry: unknown): boolean {
  return isRecord(entry) && entry['enabled'] === false;
}

export function mcpIDsOf(stdout: string): PickedItems | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isArray(parsed.value)) return undefined;
  const found: string[] = [];
  let dropped = 0;
  for (const entry of parsed.value) {
    const name = serverName(entry);
    if (name === undefined || !isMCPID(name)) dropped += 1;
    else if (!isOff(entry)) found.push(name);
  }
  return limited(found, dropped);
}

function hostileCode(code: number): boolean {
  return (
    code <= LAST_CONTROL ||
    (code >= DELETE_CODE && code <= LAST_C1) ||
    LINE_SEPARATORS.includes(code)
  );
}

function cleanText(value: string): boolean {
  if (FORBIDDEN_WORDS.some((word) => value.includes(word))) return false;
  for (const char of value) {
    if (hostileCode(char.codePointAt(0) ?? 0)) return false;
  }
  return true;
}

export function isSkillFile(file: string, roots: readonly string[]): boolean {
  return (
    path.posix.isAbsolute(file) &&
    file.length <= CODEX_SKILL_PATH_LIMIT &&
    file.endsWith(SKILL_SUFFIX) &&
    path.posix.normalize(file) === file &&
    cleanText(file) &&
    roots.some((root) => file.startsWith(`${root}/`))
  );
}

function skillsText(stdout: string): string | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isArray(parsed.value)) return undefined;
  const texts = parsed.value.flatMap((item) => {
    const content = isRecord(item) ? item['content'] : undefined;
    return isArray(content)
      ? content.flatMap((part) => {
          const text = propertyOf(part, 'text', isString);
          return text?.includes(SKILLS_MARK) === true ? [text] : [];
        })
      : [];
  });
  return texts[0] ?? '';
}

function rootsOf(text: string): ReadonlyMap<string, string> {
  const table = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = ROOT_LINE.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) table.set(match[1], match[2]);
  }
  return table;
}

function listedFiles(text: string): readonly string[] {
  const table = rootsOf(text);
  return text.split('\n').flatMap((line) => {
    const match = FILE_LINE.exec(line);
    const base = match?.[1] === undefined ? undefined : table.get(match[1]);
    return base === undefined || match?.[2] === undefined ? [] : [`${base}/${match[2]}`];
  });
}

function insideRoots(file: string, roots: readonly string[]): boolean {
  return roots.some((root) => file.startsWith(`${root}/`));
}

export function skillFilesOf(
  stdout: string,
  roots: readonly string[],
  limit = CODEX_DISCOVERY_LIMIT,
): PickedItems | undefined {
  const text = skillsText(stdout);
  if (text === undefined) return undefined;
  const mine = listedFiles(text).filter((file) => insideRoots(file, roots));
  const clean = mine.filter((file) => isSkillFile(file, roots));
  return limited(clean, mine.length - clean.length, limit);
}

export function mcpOffWords(ids: readonly string[]): readonly string[] {
  return ids.flatMap((id) => ['-c', `mcp_servers.${id}.enabled=false`]);
}

export function skillsOffWords(files: readonly string[]): readonly string[] {
  if (files.length === 0) return [];
  const entries = files.map((file) => `{path="${file}",enabled=false}`);
  return ['-c', `skills.config=[${entries.join(',')}]`];
}

export function skillRootsOf(home: string, codexHome: string | undefined): readonly string[] {
  const roots = [
    path.posix.join(home, '.codex', 'skills'),
    path.posix.join(home, '.agents', 'skills'),
  ];
  const named =
    codexHome !== undefined && path.posix.isAbsolute(codexHome)
      ? [path.posix.join(codexHome, 'skills')]
      : [];
  return path.posix.isAbsolute(home) ? [...new Set([...roots, ...named])] : named;
}
