import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '../../scripts/airlocks/script-io.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

const RULE = 'max-lines';
const SCOPE: readonly string[] = ['packages/**/*.ts', 'tools/**/*.ts'];
const EXPECTED_ENTRY: readonly unknown[] = [
  'error',
  { max: 400, skipBlankLines: true, skipComments: true },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const loadRslintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'rslint.config.ts')).href);
  return asList(isRecord(loaded) ? loaded['default'] : undefined).filter(isRecord);
};

const loadOxlintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const parsed = await parseJson(
    readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    'oxlint config',
  );
  const config = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  return [config, ...asList(config['overrides']).filter(isRecord)];
};

describe('max-lines in the root configs', () => {
  it('[ML-01] the rslint config holds max-lines at error with the three options for packages and tools', async () => {
    const holders = (await loadRslintBlocks()).filter((block) => RULE in rulesOf(block));
    expect(holders.length).toBe(1);
    const [holder] = holders;
    expect(rulesOf(holder ?? {})[RULE]).toEqual(EXPECTED_ENTRY);
    expect(asList(holder?.['files'])).toEqual(SCOPE);
  });

  it('[ML-02] [regression] the oxlint config does not enable max-lines', async () => {
    const blocks = await loadOxlintBlocks();
    const everyRule = blocks.flatMap((block) => Object.keys(rulesOf(block)));
    expect(everyRule.length).toBeGreaterThan(0);
    expect(everyRule.filter((id) => id === RULE || id.endsWith(`/${RULE}`))).toEqual([]);
  });

  it('[ML-03] no rslint block turns max-lines off or loosens it', async () => {
    const blocks = await loadRslintBlocks();
    const entries = blocks.flatMap((block) =>
      RULE in rulesOf(block) ? [rulesOf(block)[RULE]] : [],
    );
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).toEqual(EXPECTED_ENTRY);
    }
  });
});
