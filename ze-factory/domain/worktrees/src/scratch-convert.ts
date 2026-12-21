import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { isRegularChange } from './scratch-raw.ts';
import type { RawEntry } from './scratch-raw.ts';
import type { Staged } from './scratch-keep.ts';

const SAFE_AUTOCRLF: readonly string[] = Object.freeze(['false', 'no', 'off', '0', 'input']);
const BASE = 'HEAD';

interface Setting {
  readonly path: string;
  readonly attribute: string;
  readonly value: string;
}

export function settingsOf(text: string): readonly Setting[] | undefined {
  const parts = text.split('\0');
  if (parts.at(-1) === '') parts.pop();
  if (parts.length % 3 !== 0) return undefined;
  const found: Setting[] = [];
  for (let at = 0; at < parts.length; at += 3) {
    found.push({
      path: parts[at] ?? '',
      attribute: parts[at + 1] ?? '',
      value: parts[at + 2] ?? '',
    });
  }
  return found;
}

function converting(setting: Setting, crlf: boolean): boolean {
  switch (setting.attribute) {
    case 'filter':
    case 'working-tree-encoding':
    case 'ident':
      return setting.value !== 'unspecified' && setting.value !== 'unset';
    case 'eol':
      return setting.value !== 'unspecified';
    case 'text':
      return crlf && (setting.value === 'set' || setting.value === 'auto');
    default:
      return false;
  }
}

type Configs = { readonly reason: string } | { readonly crlf: boolean };

function configsOf(git: GitPort, path: string): Op<Configs> {
  return op('scratch-convert-config')(async (ctx) => {
    const auto = await ctx.use(attemptGit(git.configValue(path, 'core.autocrlf')));
    if (!auto.ok) return { reason: `the config of ${path} cannot be read: ${auto.detail}` };
    if (auto.value !== undefined && !SAFE_AUTOCRLF.includes(auto.value.toLowerCase())) {
      return {
        reason: `${path} sits in a repository whose core.autocrlf is ${auto.value}, which converts line ends when a file is restored`,
      };
    }
    const eol = await ctx.use(attemptGit(git.configValue(path, 'core.eol')));
    if (!eol.ok) return { reason: `the config of ${path} cannot be read: ${eol.detail}` };
    return { crlf: eol.value?.toLowerCase() === 'crlf' };
  });
}

function attributeReason(
  git: GitPort,
  input: { readonly path: string; readonly paths: readonly string[]; readonly crlf: boolean },
): Op<string | undefined> {
  return op('scratch-convert-attributes')(async (ctx) => {
    for (const source of [undefined, BASE]) {
      const read = await ctx.use(attemptGit(git.checkAttributes(input.path, input.paths, source)));
      if (!read.ok) return `the attributes of ${input.path} cannot be read: ${read.detail}`;
      const settings = settingsOf(read.value);
      if (settings === undefined) return `the attributes of ${input.path} cannot be parsed`;
      const hit = settings.find((setting) => converting(setting, input.crlf));
      if (hit !== undefined) {
        return `${input.path} has a ${hit.attribute} rule on ${hit.path} that converts bytes when a patch is restored`;
      }
    }
    return undefined;
  });
}

export function conversionReason(
  git: GitPort,
  staged: Staged,
  copy: readonly RawEntry[],
): Op<string | undefined> {
  const paths = copy.filter(isRegularChange).map((entry) => entry.path);
  return op('scratch-conversion-reason')(async (ctx) => {
    if (paths.length === 0) return undefined;
    const config = await ctx.use(configsOf(git, staged.path));
    if ('reason' in config) return config.reason;
    return ctx.use(attributeReason(git, { path: staged.path, paths, crlf: config.crlf }));
  });
}
