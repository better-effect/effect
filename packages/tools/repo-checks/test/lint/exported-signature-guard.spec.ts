import { globSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import {
  HOST_NAMES,
  REPO_ROOT,
  effectiveRules,
} from '../../../../lint/test/support/effective-rules.ts';
import type { HostName } from '../../../../lint/test/support/effective-rules.ts';

const GUARD_RULE = '@better-effect/explicit-return-type';
const PACKAGE_SOURCE = 'packages/core/src/index.ts';
const UNGUARDED_FILES: readonly string[] = [
  'packages/core/test/unreachable.spec.ts',
  'tools/scripts/changed-lint.ts',
];
const LIBRARY_CONFIGS = 'packages/*/tsconfig.lib.json';

interface GuardState {
  readonly host: HostName;
  readonly level: unknown;
  readonly resolved: boolean;
}

const guardStates = async (file: string): Promise<readonly GuardState[]> =>
  Promise.all(
    HOST_NAMES.map(async (host): Promise<GuardState> => {
      const rules = await effectiveRules(host, file);
      return { host, level: rules[GUARD_RULE], resolved: Object.keys(rules).length > 0 };
    }),
  );

const everyHost = (level: string | undefined): readonly GuardState[] =>
  HOST_NAMES.map((host) => ({ host, level, resolved: true }));

const parseHost: ts.ParseConfigFileHost = {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: () => undefined,
};

const isolatedDeclarationsOf = (config: string): unknown =>
  ts.getParsedCommandLineOfConfigFile(path.join(REPO_ROOT, config), undefined, parseHost)?.options
    .isolatedDeclarations;

describe('exported signature guard', () => {
  it('[RC-29] ESLint reports explicit-return-type as an error in a package source file', async () => {
    expect(await guardStates(PACKAGE_SOURCE)).toStrictEqual([
      { host: 'eslint', level: 'error', resolved: true },
      { host: 'oxlint', level: undefined, resolved: true },
    ]);
  });

  it('[RC-30][regression] no host turns the rule on for a test file or a tools file (invalid)', async () => {
    for (const file of UNGUARDED_FILES) {
      expect(await guardStates(file)).toStrictEqual(everyHost(undefined));
    }
  });

  it('[RC-31] every library tsconfig compiles with isolatedDeclarations off', () => {
    const configs = globSync(LIBRARY_CONFIGS, { cwd: REPO_ROOT });

    expect(configs.length).toBeGreaterThan(1);
    expect(
      Object.fromEntries(configs.map((config) => [config, isolatedDeclarationsOf(config)])),
    ).toStrictEqual(Object.fromEntries(configs.map((config) => [config, false])));
  });
});
