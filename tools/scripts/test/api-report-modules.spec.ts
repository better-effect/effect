import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const SCRIPTS = path.resolve(import.meta.dirname, '..');
const COMMAND = 'api-report.ts';
const INVENTORY = 'api-report-inventory.ts';
const MODULE_LINE_LIMIT = 400;
const RELATIVE_IMPORT = /from '(\.{1,2}\/[^']+)'/gu;
const INVENTORY_NAMES = /\b(?:trackedFiles|CHECK_TARGET|SOURCE_CONDITION|REQUIRED_DEPENDS_ON)\b/u;

function sourceOf(file: string): string {
  return readFileSync(path.join(SCRIPTS, file), 'utf8');
}

function lineCountOf(file: string): number {
  return sourceOf(file).trimEnd().split('\n').length;
}

function reportModulesIn(file: string): readonly string[] {
  return [...sourceOf(file).matchAll(RELATIVE_IMPORT)]
    .map(([, target = '']) => path.posix.join(path.posix.dirname(file), target))
    .filter((target) => path.posix.basename(target).startsWith('api-report'));
}

function reportModulesOf(entry: string): readonly string[] {
  const found = new Set([entry]);
  for (const file of found) {
    for (const target of reportModulesIn(file)) found.add(target);
  }
  return [...found];
}

describe('api-report: the modules of the command', () => {
  it('[ARM-01] the command, its modules and the inventory have at most 400 lines each (valid)', () => {
    const files = [...reportModulesOf(COMMAND), INVENTORY];
    expect(files.filter((file) => lineCountOf(file) > MODULE_LINE_LIMIT)).toStrictEqual([]);
  });

  it('[ARM-02] the command loads no inventory module and names no inventory check (invalid)', () => {
    const files = reportModulesOf(COMMAND);
    expect(files).toContain('api-report-settings.ts');
    expect(files).not.toContain(INVENTORY);
    expect(files.filter((file) => INVENTORY_NAMES.test(sourceOf(file)))).toStrictEqual([]);
  });
});
