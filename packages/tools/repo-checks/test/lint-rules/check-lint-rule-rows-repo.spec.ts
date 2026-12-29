import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { main } from '@better-effect/tools-lint-rules/check-lint-rule-rows';
import { REPOSITORY_ROOT } from '../../src/index.ts';
import { ROWS_ARGS } from './support/lint-rules-targets.ts';

const WRAPPER_COMMAND = 'nx run tools-lint-rules:rows';
const PACKAGE_COMMAND =
  "node packages/tools/lint-rules/src/check-lint-rule-rows.ts --files 'packages/*.ts' --files 'tools/*.ts' --catalogue packages/lint/src/catalogue.ts --rows tools/config/lint/borrowed.ts --config tools/config/lint/index.ts";
const REPOSITORY_RUN_TIMEOUT_MS = 180_000;

const readText = (file: string): string => readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');

const memberOf = (value: unknown, ...keys: readonly string[]): unknown => {
  let found = value;
  for (const key of keys) found = isRecord(found) ? found[key] : undefined;
  return found;
};

const jsonOf = (file: string, ...keys: readonly string[]): unknown => {
  const parsed: unknown = JSON.parse(readText(file));
  return memberOf(parsed, ...keys);
};

const targetList = (command: unknown): readonly string[] => {
  const text = typeof command === 'string' ? command : '';
  return / -t (\S+)/.exec(text)?.[1]?.split(',') ?? [];
};

afterEach(() => {
  rs.restoreAllMocks();
});

describe('[check-lint-rule-rows][DL-219] the gate on this repository', () => {
  it(
    '[LR-14] the repository passes: status 0 and the number of rules checked',
    async () => {
      const out = rs.spyOn(console, 'log').mockImplementation(() => {});
      const err = rs.spyOn(console, 'error').mockImplementation(() => {});
      expect(await main(ROWS_ARGS, REPOSITORY_ROOT)).toBe(0);
      expect(out.mock.calls.flat().join('\n')).toMatch(
        /^lint-rule-rows: rules checked: \d+, every enabled rule has a catalogue row$/,
      );
      expect(err.mock.calls).toEqual([]);
    },
    REPOSITORY_RUN_TIMEOUT_MS,
  );

  it('[LR-15] the repository wires the gate into the tools project, the check script and CI', () => {
    expect(jsonOf('tools/project.json', 'targets', 'lint-rule-rows')).toMatchObject({
      cache: false,
      executor: 'nx:run-commands',
      options: { command: WRAPPER_COMMAND },
    });
    expect(jsonOf('packages/tools/lint-rules/project.json', 'targets', 'rows')).toMatchObject({
      cache: false,
      dependsOn: ['^build'],
      options: { command: PACKAGE_COMMAND },
    });
    expect(targetList(jsonOf('package.json', 'scripts', 'check'))).toContain('lint-rule-rows');
    expect(readText('.github/workflows/ci.yml')).toContain(',lint-rule-rows -p tools');
  });
});
