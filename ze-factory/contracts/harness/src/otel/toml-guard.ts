import { isDeepStrictEqual } from 'node:util';
import { err, ok, op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parse, TomlError } from 'smol-toml';
import { SetupError } from './errors.ts';
import { step } from './setup-files.ts';
import type { Answer, SetupSystem } from './target.ts';

export interface OwnedKey {
  readonly path: readonly string[];
  readonly entryKeys?: readonly string[] | undefined;
}
export type OwnedKeys = readonly OwnedKey[];
type TomlDocument = Readonly<Record<string, unknown>>;

export interface TomlRewrite {
  readonly file: string;
  readonly before: string;
  readonly after: string;
  readonly owned: OwnedKeys;
}

export function parseToml(text: string): Answer<TomlDocument> {
  const parsed = settleSync((): TomlDocument => parse(`${text}\n`, { integersAsBigInt: true }));
  if (parsed.kind === 'ok') return ok(parsed.value);
  const { defect } = parsed;
  const where = defect instanceof TomlError ? ` (line ${String(defect.line)})` : '';
  return err(new SetupError({ message: `it is no valid TOML${where}`, code: 1 }));
}

function isOwnEntry(entry: unknown, entryKeys: readonly string[]): boolean {
  if (!isRecord(entry)) return false;
  const names = Object.keys(entry);
  return names.length === entryKeys.length && names.every((name) => entryKeys.includes(name));
}

function leftOf(value: unknown, { path: rest, entryKeys }: OwnedKey): unknown {
  if (rest.length > 0) {
    if (!isRecord(value)) return value;
    const table = withoutKey(value, { path: rest, entryKeys });
    const emptied = Object.keys(table).length === 0 && Object.keys(value).length > 0;
    return emptied ? undefined : table;
  }
  if (entryKeys === undefined) return undefined;
  if (!isArray(value)) return value;
  const entries = value.filter((entry) => !isOwnEntry(entry, entryKeys));
  return entries.length === 0 && value.length > 0 ? undefined : entries;
}

function withoutKey(table: TomlDocument, { path: [key, ...rest], entryKeys }: OwnedKey) {
  const kept = Object.entries(table).flatMap(([name, value]): readonly [string, unknown][] => {
    if (name !== key) return [[name, value]];
    const left = leftOf(value, { path: rest, entryKeys });
    return left === undefined ? [] : [[name, left]];
  });
  return Object.fromEntries(kept);
}

function foreignOf(table: TomlDocument, owned: OwnedKeys): TomlDocument {
  let foreign = table;
  for (const key of owned) foreign = withoutKey(foreign, key);
  return foreign;
}

export function isOwned(lines: readonly string[], owned: OwnedKeys): boolean {
  const parsed = parseToml(lines.join('\n'));
  return parsed.kind === 'ok' && Object.keys(foreignOf(parsed.value, owned)).length === 0;
}

function contains(value: unknown, wanted: unknown): boolean {
  if (!isRecord(wanted)) return isDeepStrictEqual(value, wanted);
  return (
    isRecord(value) && Object.entries(wanted).every(([name, item]) => contains(value[name], item))
  );
}

export function holdsToml(text: string, wanted: string): boolean {
  const [found, asked] = [parseToml(text), parseToml(wanted)];
  return found.kind === 'ok' && asked.kind === 'ok' && contains(found.value, asked.value);
}

export function rewriteProblem({
  before,
  after,
  owned,
}: Omit<TomlRewrite, 'file'>): string | undefined {
  const old = parseToml(before);
  if (old.kind !== 'ok') return old.kind === 'failure' ? old.error.message : 'it cannot be read';
  const next = parseToml(after);
  if (next.kind !== 'ok') return 'an own setting in it clashes with a setting of the director';
  return isDeepStrictEqual(foreignOf(old.value, owned), foreignOf(next.value, owned))
    ? undefined
    : 'the rewrite would lose or change an own setting in it';
}

export function rewriteRefusal(name: string, rewrite: TomlRewrite): string | undefined {
  const problem = rewriteProblem(rewrite);
  return problem === undefined
    ? undefined
    : `${name} (${rewrite.file} is left as it is: ${problem})`;
}

export function rewriteToml(system: SetupSystem, rewrite: TomlRewrite): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('toml-rewrite')(async (ctx) => {
    if (rewriteProblem(rewrite) !== undefined) return false;
    const { file, before, after } = rewrite;
    if (after !== before) await ctx.use(step(system.writeText(file, after)));
    return true;
  });
}

export function tomlText(text: string): string {
  return JSON.stringify(text.toWellFormed()).replaceAll('\u007F', String.raw`\u007F`);
}
