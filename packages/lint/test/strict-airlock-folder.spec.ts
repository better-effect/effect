import { afterAll, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isRecord } from '../src/kit/ast.ts';
import { PLUGIN_PREFIX, configs, plugin, presets, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry } from '../src/presets.ts';
import { makeProjects, removeProjects } from './support/airlock-projects.ts';
import type { ProjectName } from './support/airlock-projects.ts';
import { oxlintJSON } from './support/preset-rows.ts';

const RULE = `${PLUGIN_PREFIX}/airlock-at-edges`;
const OUTSIDE = 'airlockOutsideEdge';
const RECIPE_FOLDER = { airlockDirs: ['airlocks'] };
const SOURCE = [
  "import { airlock } from '@better-effect/core';",
  "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });",
  '',
].join('\n');

const projects = makeProjects();

afterAll(() => {
  removeProjects(projects);
});

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

const only = (rules: FlatConfigEntry['rules']): FlatConfigEntry => ({
  name: 'host',
  plugins: { [PLUGIN_PREFIX]: plugin },
  rules,
});

function messagesAt(
  project: ProjectName,
  file: string,
  config: readonly FlatConfigEntry[],
): readonly Linter.LintMessage[] {
  const host = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const all: readonly unknown[] = [host, ...config];
  return new Linter({ cwd: projects.at(project), configType: 'flat' })
    .verify(SOURCE, all.filter(isLinterConfig), { filename: projects.at(project, file) })
    .filter((message) => message.ruleId === RULE || message.ruleId === null);
}

function idsAt(file: string, config: readonly FlatConfigEntry[]): readonly unknown[] {
  return messagesAt('plain', file, config).map((found) => found.messageId ?? found.message);
}

describe('airlock-at-edges in the user presets', () => {
  it('[SAF-01] strict holds the rule at error and adopt at warn, both with the recipe folder', () => {
    expect(presets.strict[RULE]).toBe('error');
    expect(configs.strict[0]?.rules[RULE]).toStrictEqual(['error', RECIPE_FOLDER]);
    expect(configs.adopt[0]?.rules[RULE]).toStrictEqual(['warn', RECIPE_FOLDER]);
  });

  it('[SAF-02][regression] recommended and migrate-from-effect accept an inline airlock', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(RULE);
      expect(Object.keys(oxlintJSON(name).rules), name).not.toContain(RULE);
      expect(idsAt('src/memo.ts', configs[name]), name).toStrictEqual([]);
    }
  });

  it('[SAF-03] strict accepts the detected folder and the root recipe folder, and reports any other place', () => {
    for (const file of ['src/airlocks/store.ts', 'airlocks/http.ts', 'airlocks/sql/pg.ts']) {
      expect(idsAt(file, configs.strict), file).toStrictEqual([]);
    }
    for (const file of ['src/memo.ts', 'apps/web/airlocks/http.ts']) {
      expect(idsAt(file, configs.strict), file).toStrictEqual([OUTSIDE]);
    }
  });

  it('[SAF-04][regression] a later airlockDirs of the project replaces the recipe folder', () => {
    const own = only({ [RULE]: ['error', { airlockDirs: ['apps/web/airlocks'] }] });
    const config = [...configs.strict, own];
    expect(idsAt('apps/web/airlocks/http.ts', config)).toStrictEqual([]);
    expect(idsAt('airlocks/http.ts', config)).toStrictEqual([OUTSIDE]);
  });

  it('[SAF-05][regression] the rule without options knows only the detected folder', () => {
    const config = [only({ [RULE]: 'error' })];
    expect(idsAt('src/airlocks/store.ts', config)).toStrictEqual([]);
    expect(idsAt('airlocks/http.ts', config)).toStrictEqual([OUTSIDE]);
  });

  it('[SAF-06] the strict oxlint render carries the recipe folder', () => {
    const parsed: unknown = JSON.parse(renderOxlintPreset('strict'));
    const rules = isRecord(parsed) ? parsed['rules'] : undefined;
    expect(isRecord(rules) ? rules[RULE] : undefined).toStrictEqual(['error', RECIPE_FOLDER]);
  });

  it('[SAF-07] a project whose detected folder is the recipe folder reads its name once', () => {
    const [found] = messagesAt('bare', 'memo.ts', configs.strict);
    expect(found?.message).toBe(
      '`airlock(...)` or `airlockSync(...)` is called outside the border folders (`airlocks`), so throwing third-party code is turned into typed failures in the wrong place. Fix: move the call into a file under `airlocks`, export the function that holds the call from there and import it where it is used',
    );
  });
});
