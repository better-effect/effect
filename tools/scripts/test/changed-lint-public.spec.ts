import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { publicExportsOf } from '@better-effect/lint/internal';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const NO_COMMENTS = '@better-effect/no-comments';
const SOURCE_GLOB = 'packages/*/src/**/*.ts';
const MIRROR_TYPES = [
  'StandardPathSegment',
  'StandardIssue',
  'StandardResult',
  'StandardSchema',
  'StandardJSONSchemaOptions',
  'StandardJSONSchema',
];

type ParsedRecord = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is ParsedRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const overridesOf = (): readonly ParsedRecord[] => {
  const config: unknown = JSON.parse(readFileSync(path.join(REPOSITORY, '.oxlintrc.json'), 'utf8'));
  const overrides: unknown = isRecord(config) ? config['overrides'] : undefined;
  return Array.isArray(overrides) ? overrides.filter(isRecord) : [];
};

const settingOf = (override: ParsedRecord): unknown =>
  isRecord(override['rules']) ? override['rules'][NO_COMMENTS] : undefined;

describe('[changed-lint-public] the public exports that both gates read', () => {
  it('[CLP-6] the Standard Schema mirror types of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)['packages/schema/src/types.ts']).toEqual(
      expect.arrayContaining(MIRROR_TYPES),
    );
  });

  it('[CLP-7] the no-comments option in the checked-in .oxlintrc.json equals publicExportsOf of the repository', () => {
    const source = overridesOf().find((override) => settingOf(override) !== undefined);
    expect(source?.['files']).toStrictEqual([SOURCE_GLOB]);
    expect(source === undefined ? undefined : settingOf(source)).toStrictEqual([
      'error',
      { publicExports: publicExportsOf(REPOSITORY) },
    ]);
  });

  it('[CLP-8] the real repository lists RuleHints and MigrationReport under the file that declares them, not under the barrel', () => {
    const found = publicExportsOf(REPOSITORY);
    expect(found['packages/lint/src/kit/cross-file-hints.ts']).toContain('RuleHints');
    expect(found['packages/cli/src/report-model.ts']).toContain('MigrationReport');
    expect(found['packages/cli/src/report.ts'] ?? []).not.toContain('MigrationReport');
  });
});
