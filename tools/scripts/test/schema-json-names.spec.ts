import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { listExports, resolveMainEntry } from '../package-exports.ts';
import { checkRepository, casing } from '@better-effect/tools-lint-api';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { repositoryOf } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCHEMA_FOLDER = path.join(REPO_ROOT, 'packages/schema');
const SCHEMA_SOURCES = 'packages/schema/';
const CHECK_TIMEOUT_MS = 60_000;

const RENAMED: readonly (readonly [string, string])[] = [
  ['StandardJsonSchema', 'StandardJSONSchema'],
  ['StandardJsonSchemaOptions', 'StandardJSONSchemaOptions'],
  ['JsonSchemaTarget', 'JSONSchemaTarget'],
  ['JsonSchemaOptions', 'JSONSchemaOptions'],
  ['JsonSchemaDocument', 'JSONSchemaDocument'],
];

function schemaExportNames(): ReadonlySet<string> {
  const { file = '' } = resolveMainEntry(SCHEMA_FOLDER, '.');
  const listed = assertOk(listExports([file], REPO_ROOT)).get(file) ?? [];
  return new Set(listed.map((entry) => entry.name));
}

describe('schema JSON names', () => {
  it(
    '[V-24-1] the entry exports the five capitalised JSON names and none of the old spellings',
    () => {
      const names = schemaExportNames();
      expect(RENAMED.filter(([, next]) => !names.has(next)).map(([, next]) => next)).toStrictEqual(
        [],
      );
      expect(RENAMED.filter(([old]) => names.has(old)).map(([old]) => old)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[V-24-2] no public name of a file of the schema package breaks the casing rule', () => {
    const findings = assertOk(checkRepository(repositoryOf(REPO_ROOT), [casing])).findings.filter(
      ({ file }) => file.startsWith(SCHEMA_SOURCES),
    );
    expect(findings.map(({ name }) => name)).toStrictEqual([]);
  });
});
