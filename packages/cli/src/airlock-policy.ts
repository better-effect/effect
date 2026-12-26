import { resolve } from 'node:path';
import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage, isArray, isRecord } from '@better-effect/kernel/guards';
import { findBorder, isInBorder, isUnderRootDir } from '@better-effect/lint/internal';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { copyStrings, snapshotOf } from './airlock-clashes.ts';
import type { Snapshot } from './airlock-clashes.ts';
import { attempt } from './airlocks/attempt.ts';
import { hintEntries, toRelative, usesEffect } from './codemod-rules.ts';
import type { Ports } from './ports.ts';
import type { SiteDraft } from './types.ts';

export interface PolicyFailure {
  readonly message: string;
  readonly files: readonly string[];
}

export interface AirlockPolicy {
  readonly borders: ReadonlyMap<string, readonly string[]>;
  readonly failure?: PolicyFailure;
}

interface EdgeEntry {
  readonly airlockDirs: readonly string[];
  readonly allowDirs: readonly string[];
}

const EDGE_RULE = '@better-effect/airlock-at-edges';
const LIFT_RULE = 'migrate-promise-interop';
const ERROR_LEVELS: readonly unknown[] = Object.freeze([2, 'error']);
const NO_CONFIG_MESSAGE = 'Could not find config file';
const AIRLOCK_MESSAGES: ReadonlySet<string> = new Set(['autoAirlock', 'autoCallback']);

function edgeEntryIn(config: unknown): EdgeEntry | undefined {
  const rules = isRecord(config) ? config['rules'] : undefined;
  const entry = isRecord(rules) ? rules[EDGE_RULE] : undefined;
  const parts: readonly unknown[] = isArray(entry) ? entry : [entry];
  const [level, options] = parts;
  if (!ERROR_LEVELS.includes(level)) return undefined;
  const given: Readonly<Record<string, unknown>> = isRecord(options) ? options : {};
  const { airlockDirs, allowDirs } = given;
  return {
    airlockDirs: copyStrings(airlockDirs ?? []),
    allowDirs: copyStrings(allowDirs ?? []),
  };
}

const readEdgeEntry = (eslint: ESLint, path: string) =>
  op('readEdgeEntry')(async (): Promise<Snapshot<EdgeEntry | undefined>> => {
    const loaded = await attempt(async (): Promise<unknown> => eslint.calculateConfigForFile(path));
    if (loaded.kind === 'ok') return snapshotOf(() => edgeEntryIn(loaded.value));
    const text = snapshotOf(() => errorMessage(causeOf(loaded)));
    const message = text.kind === 'read' ? text.value : text.message;
    return message.includes(NO_CONFIG_MESSAGE)
      ? { kind: 'read', value: undefined }
      : { kind: 'unreadable', message };
  });

function bordersFor(
  cwd: string,
  path: string,
  entry: EdgeEntry | undefined,
): readonly string[] | undefined {
  if (entry === undefined || isUnderRootDir(path, cwd, entry.allowDirs)) return undefined;
  const found = findBorder(path, cwd, entry.airlockDirs);
  if (found.kind !== 'ok' || isInBorder(path, cwd, found.value)) return undefined;
  return found.value.borders;
}

const effectFilesOf = (cwd: string, files: readonly string[], ports: Ports) =>
  op('effectFilesOf')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    for (const file of files) {
      const path = resolve(cwd, file);
      if (await ctx.use(usesEffect(path, ports))) found.push(toRelative(cwd, path));
    }
    return found;
  });

export const readAirlockPolicy = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<AirlockPolicy> =>
  op('readAirlockPolicy')(async (ctx): Promise<AirlockPolicy> => {
    const effectFiles = await ctx.use(effectFilesOf(cwd, files, ports));
    const borders = new Map<string, readonly string[]>();
    const eslint = new ESLint({ cwd });
    for (const [index, file] of effectFiles.entries()) {
      const path = resolve(cwd, file);
      const entry = await ctx.use(readEdgeEntry(eslint, path));
      if (entry.kind === 'unreadable') {
        const failure = { message: entry.message, files: effectFiles.slice(index) };
        return { borders, failure };
      }
      const found = bordersFor(cwd, path, entry.value);
      if (found !== undefined) borders.set(file, found);
    }
    return { borders };
  });

function takesMark(plugin: ESLint.Plugin): boolean {
  const schema: unknown = plugin.rules?.[LIFT_RULE]?.meta?.schema;
  return isArray(schema) ? schema.length > 0 : isRecord(schema);
}

export interface MarkInput {
  readonly plugin: ESLint.Plugin;
  readonly mark: string;
  readonly ruleOptions: Readonly<Record<string, unknown>>;
  readonly rules: Linter.RulesRecord;
}

export function markEntries(policy: AirlockPolicy, input: MarkInput): readonly Linter.Config[] {
  if (!takesMark(input.plugin)) return [];
  const given = input.ruleOptions[LIFT_RULE];
  const options = { ...(isRecord(given) ? given : {}), createdMark: input.mark };
  const files = [...policy.borders.keys()].map((file) => [file, { [LIFT_RULE]: {} }] as const);
  return hintEntries(new Map(files), { [LIFT_RULE]: options }, input.rules);
}

export function policyNotes(
  policy: AirlockPolicy,
  plugin: ESLint.Plugin,
  applied: readonly SiteDraft[],
): readonly string[] {
  const created = new Set(
    applied
      .filter(({ rule, messageID }) => rule === LIFT_RULE && AIRLOCK_MESSAGES.has(messageID))
      .map(({ file }) => file),
  );
  const { borders, failure } = policy;
  const unjudged = (failure?.files ?? []).filter((file) => created.has(file));
  const unmarked = takesMark(plugin) ? [] : [...borders.keys()].filter((file) => created.has(file));
  return [
    ...(unjudged.length === 0
      ? []
      : [
          `codemod: airlocks stay inline in ${unjudged.join(', ')}: the ESLint config cannot be loaded: ${failure?.message ?? ''}`,
        ]),
    ...(unmarked.length === 0
      ? []
      : [
          `codemod: airlocks stay inline in ${unmarked.join(', ')}: the lint plugin is too old to move them; update @better-effect/lint`,
        ]),
  ];
}
