import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { git } from '@better-effect/tools-io/git';
import type { GateFailure } from './commits.ts';

const GENERATED_ATTRIBUTE = 'linguist-generated';
const GENERATOR_ATTRIBUTE = 'generator';
const GATE_ATTRIBUTE = 'gate';
const GENERATED_VALUES: readonly string[] = Object.freeze(['true', 'set']);
const UNSPECIFIED_VALUES: readonly string[] = Object.freeze(['', 'set', 'unset', 'unspecified']);
const JSON_EXTENSION = '.json';

export interface Attributes {
  readonly generated: boolean;
  readonly generator: boolean;
  readonly gate: boolean;
}

function attributeRecords(output: string): ReadonlyMap<string, Attributes> {
  const fields = output.split('\0');
  const result = new Map<string, Map<string, string>>();
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const file = String(fields[index]);
    const name = String(fields[index + 1]);
    const value = String(fields[index + 2]);
    const values = result.get(file) ?? new Map<string, string>();
    values.set(name, value);
    result.set(file, values);
  }
  return new Map(
    [...result].map(([file, values]) => {
      const generated = GENERATED_VALUES.includes(values.get(GENERATED_ATTRIBUTE) ?? '');
      const generator = !UNSPECIFIED_VALUES.includes(values.get(GENERATOR_ATTRIBUTE) ?? '');
      const gate = !UNSPECIFIED_VALUES.includes(values.get(GATE_ATTRIBUTE) ?? '');
      return [file, { generated, generator, gate }];
    }),
  );
}

export async function generatedAttributes(
  cwd: string,
  base: string,
  files: readonly string[],
): Promise<Result<ReadonlyMap<string, Attributes>, GateFailure>> {
  if (files.length === 0) return ok(new Map());
  const input = `${files.join('\0')}\0`;
  const output = await git(
    cwd,
    [
      'check-attr',
      '-z',
      '--stdin',
      '--source',
      base,
      GENERATED_ATTRIBUTE,
      GENERATOR_ATTRIBUTE,
      GATE_ATTRIBUTE,
    ],
    input,
  );
  return output.kind === 'ok' ? ok(attributeRecords(output.value)) : output;
}

export function isGenerated(attributes: Attributes | undefined): boolean {
  return (
    attributes !== undefined && attributes.generated && attributes.generator && attributes.gate
  );
}

function numstatRecords(output: string): ReadonlyMap<string, readonly [string, string]> {
  const records = new Map<string, readonly [string, string]>();
  for (const record of output.split('\0').filter((entry) => entry !== '')) {
    const firstTab = record.indexOf('\t');
    const secondTab = record.indexOf('\t', firstTab + 1);
    if (firstTab < 0 || secondTab < 0) continue;
    const added = record.slice(0, firstTab);
    const deleted = record.slice(firstTab + 1, secondTab);
    const file = record.slice(secondTab + 1);
    records.set(file, [added, deleted]);
  }
  return records;
}

function sameJSON(before: unknown, after: unknown): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}

function childrenOf(value: unknown): ReadonlyMap<string, unknown> | undefined {
  if (Array.isArray(value))
    return new Map(value.map((item: unknown, index) => [String(index), item]));
  return isRecord(value) ? new Map(Object.entries(value)) : undefined;
}

function gainsLastItem(before: unknown, after: unknown): boolean {
  if (Array.isArray(before) && Array.isArray(after) && after.length === before.length + 1) {
    return sameJSON(before, after.slice(0, before.length));
  }
  const oldChildren = childrenOf(before);
  const newChildren = childrenOf(after);
  if (oldChildren === undefined || newChildren === undefined) return false;
  if (!sameJSON([...oldChildren.keys()], [...newChildren.keys()])) return false;
  const changed = [...oldChildren.keys()].filter(
    (key) => !sameJSON(oldChildren.get(key), newChildren.get(key)),
  );
  const [only] = changed;
  return (
    changed.length === 1 &&
    only !== undefined &&
    gainsLastItem(oldChildren.get(only), newChildren.get(only))
  );
}

function isListAppend(beforeText: string, afterText: string): boolean {
  const parsed = settleSync((): { readonly before: unknown; readonly after: unknown } => ({
    before: JSON.parse(beforeText),
    after: JSON.parse(afterText),
  }));
  return parsed.kind === 'ok' && gainsLastItem(parsed.value.before, parsed.value.after);
}

export async function keepWhere(
  files: readonly string[],
  test: (file: string) => Promise<Result<boolean, GateFailure>>,
): Promise<Result<readonly string[], GateFailure>> {
  const kept: string[] = [];
  for (const file of files) {
    const verdict = await test(file);
    if (verdict.kind !== 'ok') return verdict;
    if (verdict.value) kept.push(file);
  }
  return ok(kept);
}

async function appendsListEntry(
  cwd: string,
  base: string,
  red: string,
  file: string,
): Promise<Result<boolean, GateFailure>> {
  const before = await git(cwd, ['show', `${base}:${file}`]);
  if (before.kind !== 'ok') return before;
  const after = await git(cwd, ['show', `${red}:${file}`]);
  return after.kind === 'ok' ? ok(isListAppend(before.value, after.value)) : after;
}

export async function oneLineAdditions(
  cwd: string,
  base: string,
  red: string,
  files: readonly string[],
): Promise<Result<ReadonlySet<string>, GateFailure>> {
  if (files.length === 0) return ok(new Set());
  const output = await git(cwd, [
    'diff',
    '--no-renames',
    '--diff-filter=M',
    '--numstat',
    '-z',
    base,
    red,
    '--',
    ...files,
  ]);
  if (output.kind !== 'ok') return output;
  const records = [...numstatRecords(output.value)];
  const single = records
    .filter(([, [added, deleted]]) => added === '1' && deleted === '0')
    .map(([file]) => file);
  const listed = records
    .filter(
      ([file, [added, deleted]]) =>
        file.endsWith(JSON_EXTENSION) && added === '2' && deleted === '1',
    )
    .map(([file]) => file);
  const appended = await keepWhere(listed, async (file) => appendsListEntry(cwd, base, red, file));
  return appended.kind === 'ok' ? ok(new Set([...single, ...appended.value])) : appended;
}
