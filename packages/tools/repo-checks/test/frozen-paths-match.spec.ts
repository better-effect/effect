import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { FROZEN_PATTERNS, isFrozenPath } from '../../../../tools/scripts/frozen-diff.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

const CONFIG = 'ze-factory/config/ze-factory.json';

function configuredPatterns(text: string): readonly string[] {
  const parsed: unknown = JSON.parse(text);
  const listed = isRecord(parsed) ? parsed['frozenPaths'] : undefined;
  return isArray(listed) ? listed.map(String) : [];
}

describe('the frozen paths of the tools and of the runner', () => {
  it('[FPM-01] both lists hold the same patterns', () => {
    const configured = configuredPatterns(readFileSync(path.join(REPOSITORY_ROOT, CONFIG), 'utf8'));
    const own = FROZEN_PATTERNS.map(({ source }) => source.replaceAll(String.raw`\/`, '/'));
    expect(own.length).toBeGreaterThan(0);
    expect(own.toSorted()).toStrictEqual([...configured].toSorted());
  });

  it('[FPM-02] a feature file is frozen, and an old one in the plan folder is not', () => {
    expect(isFrozenPath('packages/core/run.feature.md')).toBe(true);
    expect(isFrozenPath('ai-plans/bdd/core/run.feature.md')).toBe(false);
    expect(isFrozenPath('docs/run.feature.md.txt')).toBe(false);
    expect(isFrozenPath('docs/feature.md')).toBe(false);
  });

  it('[FPM-03] a config with no list has no pattern', () => {
    expect(configuredPatterns('{}')).toStrictEqual([]);
    expect(configuredPatterns('{"frozenPaths":"test/"}')).toStrictEqual([]);
  });
});
