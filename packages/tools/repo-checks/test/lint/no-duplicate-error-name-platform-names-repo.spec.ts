import { describe, expect, it } from '@rstest/core';
import { isRecord } from '../../../../lint/src/kit/ast.ts';
import {
  REPO_MODULES,
  jsonFile,
  levelIn,
} from '../../../../lint/test/support/platform-names-config.ts';

const SOURCE_GLOB = 'packages/*/src/**/*.ts';
function entriesOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function setsFullList(entry: Readonly<Record<string, unknown>>): boolean {
  const level = levelIn(entry);
  return (
    Array.isArray(level) &&
    level.some((option) => isRecord(option) && option['platformNames'] === 'all')
  );
}

function expectOneSourceOnlyFullList(
  entries: readonly Readonly<Record<string, unknown>>[],
  expectedKeys: readonly string[] = ['files', 'rules'],
): void {
  const naming = entries.filter((entry) => levelIn(entry) !== undefined);
  const full = naming.filter(setsFullList);
  const shapes = full.map((entry) => ({
    keys: Object.keys(entry).toSorted(),
    files: entry['files'],
    level: levelIn(entry),
  }));
  expect(shapes).toStrictEqual([
    {
      keys: expectedKeys,
      files: [SOURCE_GLOB],
      level: FULL_LIST_LEVEL,
    },
  ]);
  expect(naming.at(-1)).toBe(full[0]);
}

const FULL_LIST_LEVEL = ['error', { platformNames: 'all', namedErrorModules: REPO_MODULES }];

describe('[no-duplicate-error-name] options, catalogue and configs', () => {
  it('[no-duplicate-error-name] [DEN-13] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });

  it('[no-duplicate-error-name] [DEN-14] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });

  it('[no-duplicate-error-name] [DEN-15] the repository oxlint config uses the full list on package sources only', () => {
    const config = jsonFile('.oxlintrc.json');
    expect(setsFullList(config)).toBe(false);
    expectOneSourceOnlyFullList(entriesOf(config['overrides']));
  });
});
