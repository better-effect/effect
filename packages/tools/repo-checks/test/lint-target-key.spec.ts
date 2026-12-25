import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { lintTargets } from './support/lint-targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const RULE_SOURCES = { input: 'production', projects: ['lint', 'kernel'] };

function holdsRules(inputs: readonly unknown[]): boolean {
  return inputs.some((entry) => JSON.stringify(entry) === JSON.stringify(RULE_SOURCES));
}

describe('the cache key of lint: unit tests generated from this BDD description: Given that the lint of each project loads the rules of packages/lint and the kernel that they call from their sources, When Nx makes the key of a lint task, Then the key of each project holds the sources of the rules and of the kernel, so an edit of either is no cache hit (LTK-01), the sources stand in the inputs of the target, because Nx refuses another project inside a named input (LTK-02), and a target that names its own inputs without the rules is reported (LTK-03)', () => {
  it('[LTK-01] the lint target of every project has the sources of the lint rules and of the kernel in its inputs (valid)', () => {
    const targets = lintTargets(REPO_ROOT);
    expect(targets.length).toBeGreaterThan(50);
    const without = targets.filter(({ inputs }) => !holdsRules(inputs)).map(({ name }) => name);
    expect(without).toStrictEqual([]);
  });

  it('[LTK-02] no named input of nx.json names another project (invalid)', () => {
    const nx: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'nx.json'), 'utf8'));
    const named = isRecord(nx) && isRecord(nx['namedInputs']) ? nx['namedInputs'] : {};
    const entries = Object.values(named).flatMap((list) => (isArray(list) ? list : []));
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter((entry) => isRecord(entry) && 'projects' in entry)).toStrictEqual([]);
  });

  it('[LTK-03] an inputs list with other entries only does not hold the rules (exceptional)', () => {
    expect(holdsRules(['default', 'lintConfig', { input: 'production' }])).toBe(false);
    expect(holdsRules([{ input: 'production', projects: ['lint'] }])).toBe(false);
    expect(holdsRules([])).toBe(false);
  });
});
