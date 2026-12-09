import path from 'node:path';
import { pathExists, readJsonFile } from './airlocks/clean-room-io.ts';
import type { CleanRoomError } from './errors.ts';
import type { Result } from '@better-effect/kernel';

export const DEFAULT_UPSTREAM = 'ai-plans/upstream/effect-src';

export const DEFAULT_ALLOW_FILE = 'tools/scripts/clean-room-allow.json';

export function repoRoot(): string {
  return path.resolve(import.meta.dirname, '..', '..', '..', '..');
}

const SIZE_CONFIG = '.jscpd.json';
const VALUE_OPTIONS: readonly string[] = Object.freeze([
  '--upstream',
  '--root',
  '--allow',
  '--skip',
]);
const ISSUE_PATTERN = Object.freeze(/#[1-9][0-9]*/);

export interface Options {
  readonly paths: readonly string[];
  readonly skips: readonly string[];
  readonly upstream: string;
  readonly allow: string;
}

export interface AllowEntry {
  readonly ours: string;
  readonly upstream: string;
}

export interface Size {
  readonly minTokens: number;
  readonly minLines: number;
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeValue(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

export function describeFailure(result: Result<unknown, CleanRoomError>): string {
  switch (result.kind) {
    case 'failure':
      return result.error.message;
    case 'defect':
      return describeValue(result.defect);
    case 'aborted':
      return describeValue(result.reason);
    case 'ok':
      return '';
    default:
      return result satisfies never;
  }
}

export function parseArgs(args: readonly string[]): Options | string {
  const paths: string[] = [];
  const skips: string[] = [];
  const settings = { upstream: DEFAULT_UPSTREAM, allow: DEFAULT_ALLOW_FILE };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (!VALUE_OPTIONS.includes(arg)) {
      if (arg.startsWith('--')) return `unknown option: ${arg}`;
      paths.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) return `missing value for ${arg}`;
    index++;
    if (arg === '--upstream') settings.upstream = value;
    else if (arg === '--allow') settings.allow = value;
    else if (arg === '--skip') skips.push(value);
    else paths.push(value);
  }
  return { paths, skips, upstream: settings.upstream, allow: settings.allow };
}

function parseAllowEntry(entry: unknown): AllowEntry | undefined {
  if (!isRecord(entry)) return undefined;
  const { ours, upstream, reason } = entry;
  if (typeof ours !== 'string' || typeof upstream !== 'string' || typeof reason !== 'string') {
    return undefined;
  }
  return ISSUE_PATTERN.test(reason) ? { ours, upstream } : undefined;
}

export async function loadAllowed(file: string): Promise<readonly AllowEntry[] | string> {
  if (!(await pathExists(file))) return [];
  const data = await readJsonFile(file);
  if (data.kind !== 'ok') return `${file}: ${describeFailure(data)}`;
  const entries = isRecord(data.value) ? data.value['clones'] : undefined;
  if (!Array.isArray(entries)) {
    return `${file}: expected { "clones": [{ "ours", "upstream", "reason" }] }`;
  }
  const allowed: AllowEntry[] = [];
  for (const entry of entries) {
    const parsed = parseAllowEntry(entry);
    if (parsed === undefined) {
      return `${file}: every entry needs a string "ours", "upstream" and a "reason" with #<issue>`;
    }
    allowed.push(parsed);
  }
  return allowed;
}

export async function loadSize(): Promise<Size | string> {
  const data = await readJsonFile(path.join(repoRoot(), SIZE_CONFIG));
  if (data.kind !== 'ok') return `${SIZE_CONFIG}: ${describeFailure(data)}`;
  if (!isRecord(data.value)) return `${SIZE_CONFIG}: expected an object`;
  const { minTokens, minLines } = data.value;
  if (typeof minTokens !== 'number' || typeof minLines !== 'number') {
    return `${SIZE_CONFIG}: needs numbers minTokens and minLines`;
  }
  return { minTokens, minLines };
}
