import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseJsonText, readTextFile } from './airlocks/listed-io.ts';
import { isArray } from '@better-effect/kernel/guards';

export const LISTED_FILE = 'tools/scripts/changed-lint-listed.json';
export const INLINE_DISABLE = 'inline disable';
export const MISSING_LISTED = 'listed file is missing';
export const DIRECTIVE_NAMES: readonly string[] = Object.freeze([
  ['eslint', 'disable'].join('-'),
  ['oxlint', 'disable'].join('-'),
  ['rslint', 'disable'].join('-'),
  ['@ts', 'ignore'].join('-'),
  ['@ts', 'expect-error'].join('-'),
  ['@ts', 'nocheck'].join('-'),
]);

export type Listed =
  | { readonly ok: true; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

function isStringList(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((entry) => typeof entry === 'string');
}

export async function readListed(root: string): Promise<Listed> {
  const file = path.join(root, LISTED_FILE);
  if (!existsSync(file)) return { ok: true, files: [] };
  const text = await readTextFile(file, LISTED_FILE);
  if (!text.ok) return { ok: false, reason: text.reason };
  const parsed = await parseJsonText(text.value, LISTED_FILE);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  if (!isStringList(parsed.value)) {
    return { ok: false, reason: `${LISTED_FILE} is not an array of strings` };
  }
  return { ok: true, files: parsed.value };
}

export async function directiveFindings(
  root: string,
  files: readonly string[],
): Promise<readonly string[]> {
  const lines: string[] = [];
  for (const file of files) {
    const location = path.join(root, file);
    if (!existsSync(location)) {
      lines.push(`${file} ${MISSING_LISTED}`);
      continue;
    }
    const text = await readTextFile(location, file);
    if (!text.ok) {
      lines.push(text.reason);
    } else if (DIRECTIVE_NAMES.some((name) => text.value.includes(name))) {
      lines.push(`${file} ${INLINE_DISABLE}`);
    }
  }
  return lines;
}
