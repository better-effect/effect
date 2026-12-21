import { devNull } from 'node:os';
import { afterEach, beforeEach, rs } from '@rstest/core';

const GIT_PREFIX = 'GIT_';
const ISOLATED_GIT: Readonly<Record<string, string>> = Object.freeze({
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  HOME: devNull,
  XDG_CONFIG_HOME: devNull,
});

export function stubEnvironment(overrides: Readonly<Record<string, string | undefined>>): void {
  for (const [name, value] of Object.entries(overrides)) rs.stubEnv(name, value);
}

export function useIsolatedGit(): void {
  beforeEach(() => {
    const inherited = Object.keys(process.env).filter((name) => name.startsWith(GIT_PREFIX));
    stubEnvironment({
      ...Object.fromEntries(inherited.map((name) => [name, undefined])),
      ...ISOLATED_GIT,
    });
  });
  afterEach(() => {
    rs.unstubAllEnvs();
  });
}
