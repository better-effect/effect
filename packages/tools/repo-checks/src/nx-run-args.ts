import { readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';

export const REPOSITORY_ROOT: string = Object.freeze(
  path.resolve(import.meta.dirname, '../../../..'),
);

const NX_ARGUMENT = Object.freeze(/^\{args\.[\w-]+\}$/u);

function commandOf(projectFolder: string, target: string): string {
  const file = path.join(REPOSITORY_ROOT, projectFolder, 'project.json');
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const targets: unknown = Reflect.get(Object(parsed), 'targets');
  const options: unknown = Reflect.get(Object(Reflect.get(Object(targets), target)), 'options');
  const command: unknown = Reflect.get(Object(options), 'command');
  if (typeof command !== 'string') return unreachable(`${file}: ${target} has no command`);
  return command;
}

export function nxRunArgs(projectFolder: string, target = 'run'): readonly string[] {
  const [, , ...args] = commandOf(projectFolder, target)
    .split(' ')
    .filter((word) => word !== '');
  return args.filter((arg) => !NX_ARGUMENT.test(arg));
}

export function flagValue(args: readonly string[], flag: string): string {
  const at = args.indexOf(flag);
  const value = at === -1 ? undefined : args[at + 1];
  if (value === undefined) return unreachable(`no ${flag} in ${args.join(' ')}`);
  return value;
}

export function flagValues(args: readonly string[], flag: string): readonly string[] {
  return args.flatMap((arg, index) => {
    const value = args[index + 1];
    return arg === flag && value !== undefined ? [value] : [];
  });
}
