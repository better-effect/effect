import { devNull } from 'node:os';
import process from 'node:process';
import { rs } from '@rstest/core';

export function isolateGit(): void {
  const inherited = Object.keys(process.env)
    .filter((name) => name.startsWith('GIT_'))
    .map((name): readonly [string, string | undefined] => [name, undefined]);
  const stubs: readonly (readonly [string, string | undefined])[] = [
    ...inherited,
    ['GIT_CONFIG_GLOBAL', devNull],
    ['GIT_CONFIG_NOSYSTEM', '1'],
  ];
  for (const [name, value] of stubs) rs.stubEnv(name, value);
}

export function restoreEnvironment(): void {
  rs.restoreAllMocks();
  rs.unstubAllEnvs();
}
