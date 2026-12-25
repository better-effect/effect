import { isDeepStrictEqual } from 'node:util';
import { err, ok, op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parse, TomlError } from 'smol-toml';
import { SetupError } from './errors.ts';
import { step } from './setup-files.ts';
import type { Answer, SetupSystem } from './target.ts';

export interface OwnedEntry {
  readonly texts: readonly string[];
  readonly fixed: Readonly<Record<string, unknown>>;
}
export interface OwnedKey {
  readonly path: readonly string[];
  readonly entry?: OwnedEntry | undefined;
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

function isOwnEntry(found: unknown, { texts, fixed }: OwnedEntry): boolean {
  if (!isRecord(found)) return false;
  const count = texts.length + Object.keys(fixed).length;
  return (
    Object.keys(found).length === count &&
    texts.every((name) => isString(found[name])) &&
    Object.entries(fixed).every(([name, value]) => found[name] === value)
  );
}

function leftOf(value: unknown, { path: rest, entry }: OwnedKey): unknown {
  if (rest.length > 0) {
    if (!isRecord(value)) return value;
    const table = withoutKey(value, { path: rest, entry });
    const emptied = Object.keys(table).length === 0 && Object.keys(value).length > 0;
    return emptied ? undefined : table;
  }
  if (entry === undefined) return undefined;
  if (!isArray(value)) return value;
  const entries = value.filter((found) => !isOwnEntry(found, entry));
  return entries.length === 0 && value.length > 0 ? undefined : entries;
}

function withoutKey(table: TomlDocument, { path: [key, ...rest], entry }: OwnedKey) {
  const kept = Object.entries(table).flatMap(([name, value]): readonly [string, unknown][] => {
    if (name !== key) return [[name, value]];
    const left = leftOf(value, { path: rest, entry });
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

export function tomlAt(text: string, path: readonly string[]): unknown {
  const parsed = parseToml(text);
  let found: unknown = parsed.kind === 'ok' ? parsed.value : undefined;
  for (const key of path) found = isRecord(found) ? found[key] : undefined;
  return found;
}

export function sameOwned(text: string, other: string, owned: OwnedKeys): boolean {
  return (
    [text, other].every((each) => parseToml(each).kind === 'ok') &&
    owned.every(({ path }) => isDeepStrictEqual(tomlAt(text, path), tomlAt(other, path)))
  );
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
