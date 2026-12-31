import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';

const MAX_MODULE_LINES = 400;

const ROWS_DIR = path.resolve(import.meta.dirname, '../src/catalogue/rows');

const ROW_MODULES: readonly string[] = Object.freeze([
  'factory.ts',
  'migrate/running.ts',
  'migrate/composition.ts',
  'migrate/source-forms.ts',
  'migrate/schema.ts',
]);

const ENFORCE_MODULES: readonly string[] = Object.freeze([
  '../rows.ts',
  'enforce/outcomes.ts',
  'enforce/resources.ts',
  'enforce/failures-and-docs.ts',
  'enforce/ops-and-imports.ts',
  'enforce/boundaries.ts',
  'enforce/borrowed.ts',
]);

const MIGRATE_IDS: readonly string[] = Object.freeze([
  'migrate-run',
  'migrate-promise-interop',
  'migrate-concurrency',
  'migrate-schedule',
  'migrate-cache',
  'migrate-services',
  'migrate-error-handling',
  'migrate-combinators',
  'migrate-time',
  'migrate-tagged-error',
  'migrate-gen',
  'migrate-resources',
  'migrate-logging',
  'migrate-imports',
  'migrate-option',
  'migrate-pipe',
  'migrate-schema',
  'migrate-cli',
]);

const lineCount = (file: string): number =>
  readFileSync(path.join(ROWS_DIR, file), 'utf8').replace(/\n$/, '').split('\n').length;

const isDeeplyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every((entry: unknown) => isDeeplyFrozen(entry)));

describe('catalogue row modules', () => {
  it('[CRM-01] holds the row factory and the migrate rows in modules of at most 400 lines', () => {
    for (const file of ROW_MODULES) {
      expect(lineCount(file), file).toBeLessThanOrEqual(MAX_MODULE_LINES);
    }
  });

  it('[CRM-03] holds rows.ts and the enforce row modules in modules of at most 400 lines', () => {
    for (const file of ENFORCE_MODULES) {
      expect(lineCount(file), file).toBeLessThanOrEqual(MAX_MODULE_LINES);
    }
  });

  it('[CRM-02] gives a catalogue no caller can change, down to every message', () => {
    expect(isDeeplyFrozen(CATALOGUE)).toBe(true);
    expect(() => Object.assign(CATALOGUE, { 0: CATALOGUE.at(1) })).toThrow(TypeError);
    const writes = CATALOGUE.slice(0, 1).flatMap((row) => [
      () => Object.assign(row, { severity: 'warn' }),
      () => Object.assign(row.presets, ['internal']),
      () => Object.assign(row.messages, { added: {} }),
    ]);
    expect(writes).toHaveLength(3);
    for (const write of writes) {
      expect(write).toThrow(TypeError);
    }
  });

  it('[regression] keeps the migrate rows first and in their order', () => {
    expect(CATALOGUE.slice(0, MIGRATE_IDS.length).map((row) => row.id)).toStrictEqual(MIGRATE_IDS);
  });
});
