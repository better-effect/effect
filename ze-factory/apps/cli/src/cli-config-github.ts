import type { GithubConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'github';
const HOST: Readonly<RegExp> = Object.freeze(/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/iu);
const USER: Readonly<RegExp> = Object.freeze(/^[a-z\d](?:[a-z\d_]|-(?=[a-z\d])){0,38}$/iu);
const VARIABLE: Readonly<RegExp> = Object.freeze(/^[A-Z][A-Z0-9_]{0,99}$/u);
const KEYS: readonly string[] = Object.freeze(['host', 'user', 'tokenEnv']);

export function githubIn(root: unknown, problems: string[]): { readonly github?: GithubConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const text = (key: string, shape: Readonly<RegExp>): Readonly<Record<string, string>> => {
    const value = section[key];
    if (value === undefined) return {};
    if (typeof value === 'string' && shape.test(value)) return { [key]: value };
    problems.push(`${KEY}.${key}`);
    return {};
  };
  if (Object.keys(section).some((key) => !KEYS.includes(key))) problems.push(KEY);
  const github: GithubConfig = {
    ...text('host', HOST),
    ...text('user', USER),
    ...text('tokenEnv', VARIABLE),
  };
  if (github.tokenEnv !== undefined && (github.user ?? github.host) !== undefined) {
    problems.push(`${KEY}.tokenEnv`);
  }
  return { github };
}
