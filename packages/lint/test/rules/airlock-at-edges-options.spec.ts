import assert from 'node:assert/strict';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { afterAll, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { airlockAtEdgesRule } from '../../src/rules/airlock-at-edges.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'airlock-at-edges';
const MESSAGE_ID = 'airlockOutsideEdge';
const UNREADABLE_ID = 'borderConfigUnreadable';
const KERNEL_CALL = [
  "import { airlock } from '@better-effect/kernel';",
  "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });",
].join('\n');
const KERNEL_OPTIONS: unknown[] = [{ allowDirs: ['packages/kernel'] }];
const WINDOWS_ROOT = 'C:\\repo';

const projects = makeProjects();

afterAll(() => {
  removeProjects(projects);
});

const isRuleModule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

function idsAt(
  cwd: string,
  filename: string,
  options: readonly unknown[],
): readonly (string | undefined)[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-drive' },
    rules: { [NAME]: airlockAtEdgesRule },
  });
  const rule = plugin.rules[NAME];
  assert(isRuleModule(rule), `${NAME} has no create function`);
  const messages = new Linter({ cwd }).verify(
    KERNEL_CALL,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: { [NAME]: rule } } },
        rules: { [`h/${NAME}`]: ['error', ...options] },
      },
    ],
    filename,
  );
  return messages.map((message) => message.messageId);
}

function onDrive(filename: string): readonly (string | undefined)[] {
  return idsAt(WINDOWS_ROOT, filename, KERNEL_OPTIONS);
}

describe(`${NAME} options and drives`, () => {
  it('[AA-12] ESLint validates the options (exceptional)', () => {
    const errorOf = (options: readonly unknown[]): string | undefined =>
      optionsError(NAME, airlockAtEdgesRule, options);
    expect(errorOf([])).toBeUndefined();
    expect(
      errorOf([{ airlockDirs: ['x'], allowDirs: ['packages/kernel'], airlockModules: ['a'] }]),
    ).toBeUndefined();
    expect(errorOf([{ airlockDirs: [] }])).toBeUndefined();
    expect(errorOf([{ airlockDirs: 3 }])).toContain('should be array');
    expect(errorOf([{ airlockModules: 'a' }])).toContain('should be array');
    expect(errorOf([{ airlockDirs: [''] }])).toContain('should NOT be shorter than 1 characters');
    expect(errorOf([{ borderDirs: ['x'] }])).toContain('should NOT have additional properties');
    expect(errorOf([{ allowDirs: [''] }])).toContain('should NOT be shorter than 1 characters');
    expect(errorOf([{ edgeDirs: ['x'] }])).toContain('should NOT have additional properties');
  });

  it('[AA-17] a project on a Windows drive is judged in ESLint (invalid)', () => {
    expect(onDrive('C:\\repo\\packages\\kernel\\src\\x.ts')).toStrictEqual([]);
    expect(onDrive('C:\\repo\\packages\\cache\\src\\x.ts')).toStrictEqual([MESSAGE_ID]);
    expect(onDrive('C:\\repo\\packages\\kernel\\..\\cache\\x.ts')).toStrictEqual([MESSAGE_ID]);
  });

  it('[AA-24] a call in an airlockDirs or allowDirs folder is not reported while the configuration is unreadable (exceptional)', () => {
    const options = [{ airlockDirs: ['src/gateways'], allowDirs: ['packages/kernel'] }];
    for (const project of ['broken', 'unreadable'] as const) {
      const cwd = projects.at(project);
      expect(idsAt(cwd, projects.at(project, 'src/gateways/x.ts'), options), project).toStrictEqual(
        [],
      );
      expect(
        idsAt(cwd, projects.at(project, 'packages/kernel/src/x.ts'), options),
        project,
      ).toStrictEqual([]);
      expect(idsAt(cwd, projects.at(project, 'src/x.ts'), options), project).toStrictEqual([
        UNREADABLE_ID,
      ]);
    }
  });
});
