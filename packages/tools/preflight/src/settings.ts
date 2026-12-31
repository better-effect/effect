import { readJsonFile } from '@better-effect/tools-io';
import type { PreflightGroup, PreflightSettings } from './preflight-model.ts';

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

function groupOf(value: unknown): PreflightGroup | undefined {
  const name = field(value, 'name');
  const command = field(value, 'command');
  const args = field(value, 'args');
  const env = field(value, 'env');
  if (typeof name !== 'string' || typeof command !== 'string') return undefined;
  if (!isTextList(args) || !isTextRecord(env)) return undefined;
  return { name, command, args, env };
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
