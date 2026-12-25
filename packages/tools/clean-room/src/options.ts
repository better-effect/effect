import { readJsonFile } from '@better-effect/tools-io';
import path from 'node:path';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';

const VALUE_OPTIONS: readonly string[] = Object.freeze([
  '--upstream',
  '--root',
  '--size',
  '--skip',
]);
const REQUIRED_OPTIONS: readonly string[] = Object.freeze(['--upstream', '--size']);

export interface Options {
  readonly paths: readonly string[];
  readonly skips: readonly string[];
  readonly upstream: string;
  readonly size: string;
}

export interface Size {
  readonly minTokens: number;
  readonly minLines: number;
}

function optionsOf(
  paths: readonly string[],
  skips: readonly string[],
  settings: ReadonlyMap<string, string>,
): Options | string {
  const missing = REQUIRED_OPTIONS.find((option) => !settings.has(option));
  if (missing !== undefined) return `missing option: ${missing}`;
  if (paths.length === 0) return 'missing roots: name each folder to scan';
  return {
    paths,
    skips,
    upstream: settings.get('--upstream') ?? '',
    size: settings.get('--size') ?? '',
  };
}

export function parseArgs(args: readonly string[]): Options | string {
  const paths: string[] = [];
  const skips: string[] = [];
  const settings = new Map<string, string>();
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
    if (arg === '--skip') skips.push(value);
    else if (arg === '--root') paths.push(value);
    else settings.set(arg, value);
  }
  return optionsOf(paths, skips, settings);
}

export function loadSize(file: string, cwd: string): Size | string {
  const name = path.basename(file);
  const data = readJsonFile(path.resolve(cwd, file));
  if (data.kind !== 'ok') return `${name}: ${outcomeMessage(data)}`;
  if (!isRecord(data.value)) return `${name}: expected an object`;
  const { minTokens, minLines } = data.value;
  if (typeof minTokens !== 'number' || typeof minLines !== 'number') {
    return `${name}: needs numbers minTokens and minLines`;
  }
  return { minTokens, minLines };
}
