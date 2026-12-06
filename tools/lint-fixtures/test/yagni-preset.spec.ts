import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  FOLDERS,
  HOSTS,
  completedViolation,
  isRecord,
  key,
  loadRuns,
  parsePayload,
  repoRoot,
  runFor,
  syntheticRun,
  violationVerdict,
} from './hosts/expectations.ts';
import type { HostName } from './hosts/expectations.ts';

const idFor = (host: HostName, rule: string): string =>
  host === 'oxlint' ? `@better-effect(${rule})` : `@better-effect/${rule}`;

const PROBES: readonly {
  readonly id: string;
  readonly file: string;
  readonly rule: string;
  readonly owner: HostName;
}[] = [
  { id: 'YP-01', file: 'floating-op.ts', rule: 'no-floating-op', owner: 'eslint' },
  { id: 'YP-01', file: 'fail-without-return.ts', rule: 'no-fail-without-return', owner: 'oxlint' },
  { id: 'YP-01', file: 'duration-string.ts', rule: 'no-duration-string', owner: 'oxlint' },
  { id: 'YP-01', file: 'generic-error.ts', rule: 'no-generic-error', owner: 'oxlint' },
];

const OFF_RULE = '@better-effect/no-generic-error';
const GLOB_CHARACTERS: readonly string[] = ['*', '?', '[', '{'];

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

const offBlocks = (blocks: readonly unknown[]): Record<string, unknown>[] =>
  blocks.filter(isRecord).filter((block) => rulesOf(block)[OFF_RULE] === 'off');

const filesOfOnlyBlock = (blocks: readonly Record<string, unknown>[]): readonly unknown[] =>
  blocks.length === 1 && blocks[0] !== undefined ? asList(blocks[0]['files']) : [];

const loadFlatConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
};

describe('lint hosts load the recommended preset', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, FOLDERS);
  });

  for (const probe of PROBES) {
    it(`[${probe.id}] ${probe.rule} is reported on ${probe.file} by its owning tool only`, () => {
      const verdicts = HOSTS.map((host) =>
        violationVerdict(
          host,
          runFor(key(host, 'violations')),
          probe.file,
          idFor(host, probe.rule),
        ),
      );
      expect(verdicts).toEqual(
        HOSTS.map((host) =>
          host === probe.owner ? completedViolation(host) : { host, problems: [], reported: false },
        ),
      );
    });
  }

  it('[YP-03] only the oxlint root config switches no-generic-error off, with one block for exact files (until #609)', async () => {
    const eslintBlocks = offBlocks(await loadFlatConfig('eslint.config.ts'));
    const rslintBlocks = offBlocks(await loadFlatConfig('rslint.config.ts'));
    const oxlintConfig: unknown = await parsePayload(
      readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    );
    const oxlintBlocks = offBlocks(isRecord(oxlintConfig) ? asList(oxlintConfig['overrides']) : []);
    expect([eslintBlocks.length, rslintBlocks.length, oxlintBlocks.length]).toEqual([0, 0, 1]);
    const listed = filesOfOnlyBlock(oxlintBlocks);
    expect(listed.length).toBeGreaterThan(0);
    const notExactFiles = listed.filter(
      (entry) =>
        typeof entry !== 'string' ||
        GLOB_CHARACTERS.some((character) => entry.includes(character)) ||
        statSync(path.join(repoRoot, entry), { throwIfNoEntry: false })?.isFile() !== true,
    );
    expect(notExactFiles).toEqual([]);
  });

  it('[YP-02] clean fixtures stay clean with the preset enabled', () => {
    for (const host of HOSTS) {
      const { result, findings } = runFor(key(host, 'clean'));
      expect({ host, problems: hostRunProblems(result, CLEAN_RUN), findings }).toEqual({
        host,
        problems: [],
        findings: [],
      });
    }
  });
});

describe('preset host verdicts', () => {
  it('[YP-04] findings from a crashed engine are not a completed run', () => {
    const rule = idFor('rslint', 'no-floating-op');
    const verdict = (status: number) => {
      const run = {
        result: syntheticRun({ status }),
        findings: [{ file: 'floating-op.ts', rule }],
      };
      return violationVerdict('rslint', run, 'floating-op.ts', rule);
    };
    expect(verdict(1)).toEqual(completedViolation('rslint'));
    expect(verdict(137)).toEqual({
      host: 'rslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });
});
