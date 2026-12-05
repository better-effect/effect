import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { hostRunProblems } from '../../scripts/lint-host-run.ts';
import {
  CLEAN_RUN,
  HOSTS,
  completedViolation,
  fixturesRoot,
  isRecord,
  parsePayload,
  repoRoot,
  runHost,
  syntheticRun,
  violationVerdict,
} from './support/host-run.ts';
import type { HostName, HostRun } from './support/host-run.ts';

const idFor = (host: HostName, rule: string): string =>
  host === 'oxlint' ? `@better-effect(${rule})` : `@better-effect/${rule}`;

const PROBES: readonly { readonly id: string; readonly file: string; readonly rule: string }[] = [
  { id: 'YP-01', file: 'floating-op.ts', rule: 'no-floating-op' },
  { id: 'YP-01', file: 'fail-without-return.ts', rule: 'no-fail-without-return' },
  { id: 'YP-01', file: 'duration-string.ts', rule: 'no-duration-string' },
  { id: 'YP-01', file: 'generic-error.ts', rule: 'no-generic-error' },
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

const runs = new Map<string, HostRun>();

const runFor = (name: string): HostRun => runs.get(name) ?? unreachable(`no host run for ${name}`);

describe('lint hosts load the recommended preset', () => {
  beforeAll(async () => {
    for (const host of HOSTS) {
      runs.set(`${host}:violations`, await runHost(host, `${fixturesRoot}/violations`));
      runs.set(`${host}:clean`, await runHost(host, `${fixturesRoot}/clean`));
    }
  });

  for (const probe of PROBES) {
    it(`[${probe.id}] ${probe.rule} is reported on ${probe.file} by every host`, () => {
      for (const host of HOSTS) {
        const run = runFor(`${host}:violations`);
        expect(violationVerdict(host, run, probe.file, idFor(host, probe.rule))).toEqual(
          completedViolation(host),
        );
      }
    });
  }

  it('[YP-03] the three root configs switch no-generic-error off with one block each, for the same exact files (until #609)', async () => {
    const eslintBlocks = offBlocks(await loadFlatConfig('eslint.config.ts'));
    const rslintBlocks = offBlocks(await loadFlatConfig('rslint.config.ts'));
    const oxlintConfig: unknown = await parsePayload(
      readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    );
    const oxlintBlocks = offBlocks(isRecord(oxlintConfig) ? asList(oxlintConfig['overrides']) : []);
    expect([eslintBlocks.length, rslintBlocks.length, oxlintBlocks.length]).toEqual([1, 1, 1]);
    const listed = filesOfOnlyBlock(eslintBlocks);
    expect(filesOfOnlyBlock(rslintBlocks)).toEqual(listed);
    expect(filesOfOnlyBlock(oxlintBlocks)).toEqual(listed);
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
      const { result, findings } = runFor(`${host}:clean`);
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
