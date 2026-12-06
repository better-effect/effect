import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { parseJson, readText } from './airlocks/script-io.ts';
import type { ScriptIoError } from './script-io-error.ts';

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
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function failureOf(result: Exclude<Result<unknown, ScriptIoError>, { kind: 'ok' }>): string {
  switch (result.kind) {
    case 'failure':
      return result.error.message;
    case 'defect':
      return String(result.defect);
    case 'aborted':
      return String(result.reason);
    default:
      return result satisfies never;
  }
}

export async function readListed(root: string): Promise<Listed> {
  const file = path.join(root, LISTED_FILE);
  if (!existsSync(file)) return { ok: true, files: [] };
  const text = await readText(file, LISTED_FILE);
  if (text.kind !== 'ok') return { ok: false, reason: failureOf(text) };
  const parsed = await parseJson(text.value, LISTED_FILE);
  if (parsed.kind !== 'ok') return { ok: false, reason: failureOf(parsed) };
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
    const text = await readText(location, file);
    if (text.kind !== 'ok') {
      lines.push(failureOf(text));
    } else if (DIRECTIVE_NAMES.some((name) => text.value.includes(name))) {
      lines.push(`${file} ${INLINE_DISABLE}`);
    }
  }
  return lines;
}
