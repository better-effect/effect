import { readJsonFile } from '@better-effect/tools-io';
import type { EnvArgs, NarrowBy, PreflightGroup, PreflightSettings } from './preflight-model.ts';

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isTextList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isTextRecord(value: unknown): value is Readonly<Record<string, string>> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

function isListRecord(value: unknown): value is Readonly<Record<string, readonly string[]>> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(isTextList)
  );
}

function envArgsOf(value: unknown): EnvArgs | undefined {
  const variable = field(value, 'variable');
  const values = field(value, 'values');
  return typeof variable === 'string' && isListRecord(values) ? { variable, values } : undefined;
}

function narrowByOf(value: unknown): NarrowBy | undefined {
  const base = field(value, 'base');
  const lockfile = field(value, 'lockfile');
  return typeof base === 'string' && typeof lockfile === 'string' ? { base, lockfile } : undefined;
}

interface GroupOptions {
  readonly continueOnFail: boolean;
  readonly argsByEnv?: EnvArgs;
  readonly narrowBy?: NarrowBy;
}

function optionalOf<Value>(
  value: unknown,
  key: string,
  read: (entry: unknown) => Value | undefined,
): { readonly bad: boolean; readonly value: Value | undefined } {
  const entry = field(value, key);
  if (entry === undefined) return { bad: false, value: undefined };
  const parsed = read(entry);
  return { bad: parsed === undefined, value: parsed };
}

function optionsOf(value: unknown): GroupOptions | undefined {
  const keep = field(value, 'continueOnFail') ?? false;
  const rule = optionalOf(value, 'argsByEnv', envArgsOf);
  const narrow = optionalOf(value, 'narrowBy', narrowByOf);
  if (typeof keep !== 'boolean' || rule.bad || narrow.bad) return undefined;
  return {
    continueOnFail: keep,
    ...(rule.value === undefined ? {} : { argsByEnv: rule.value }),
    ...(narrow.value === undefined ? {} : { narrowBy: narrow.value }),
  };
}

function groupOf(value: unknown): PreflightGroup | undefined {
  const name = field(value, 'name');
  const command = field(value, 'command');
  const args = field(value, 'args');
  const env = field(value, 'env');
  const options = optionsOf(value);
  if (typeof name !== 'string' || typeof command !== 'string') return undefined;
  if (!isTextList(args) || !isTextRecord(env) || options === undefined) return undefined;
  return { name, command, args, env, ...options };
}

export function preflightSettingsOf(file: string): PreflightSettings | undefined {
  const read = readJsonFile(file);
  if (read.kind !== 'ok') return undefined;
  const cacheDir = field(read.value, 'cacheDir');
  const logDir = field(read.value, 'logDir');
  const gitDirName = field(read.value, 'gitDirName');
  const listed = field(read.value, 'groups');
  if (typeof cacheDir !== 'string' || typeof logDir !== 'string') return undefined;
  if (typeof gitDirName !== 'string' || !Array.isArray(listed)) return undefined;
  const groups = listed.map(groupOf);
  const complete = groups.filter((group) => group !== undefined);
  return complete.length === groups.length
    ? { cacheDir, logDir, gitDirName, groups: complete }
    : undefined;
}
