import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { hostRunProblems } from '@better-effect/tools-lint-rules/lint-host-run';
import {
  CLEAN_RUN,
  FOLDERS,
  HOSTS,
  blockingFindings,
  completedViolation,
  expectRowReported,
  fixturesRoot,
  key,
  loadRuns,
  parsePayload,
  repoRoot,
  runFor,
  runHost,
  syntheticRun,
  violationVerdict,
} from './hosts/expectations.ts';
import type { HostName, HostRow } from './hosts/expectations.ts';

const idFor = (host: HostName, rule: string): string =>
  host === 'oxlint' ? `@better-effect(${rule})` : `@better-effect/${rule}`;

const ROWS: readonly HostRow[] = [
  {
    id: 'YP-01',
    file: 'floating-op.ts',
    title: 'no-floating-op is reported on floating-op.ts by its owning tool only',
    owner: 'eslint',
    rules: { eslint: '@better-effect/no-floating-op' },
  },
  {
    id: 'YP-05',
    file: 'fail-without-return.ts',
    title: 'no-fail-without-return is reported on fail-without-return.ts by its owning tool only',
    owner: 'oxlint',
    rules: { oxlint: '@better-effect(no-fail-without-return)' },
  },
  {
    id: 'YP-06',
    file: 'duration-string.ts',
    title: 'no-duration-string is reported on duration-string.ts by its owning tool only',
    owner: 'oxlint',
    rules: { oxlint: '@better-effect(no-duration-string)' },
  },
  {
    id: 'YP-07',
    file: 'generic-error.ts',
    title: 'no-generic-error is reported on generic-error.ts by its owning tool only',
    owner: 'oxlint',
    rules: { oxlint: '@better-effect(no-generic-error)' },
  },
  {
    id: 'YP-08',
    file: 'raw-library-call.ts',
    title: 'no-raw-library-call is reported on raw-library-call.ts by its owning tool only',
    owner: 'eslint',
    rules: { eslint: '@better-effect/no-raw-library-call' },
  },
];

const OFF_RULE = '@better-effect/no-generic-error';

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

const loadFlatConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
};

describe('lint hosts load the recommended preset', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, FOLDERS);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }

  it('[YP-03] no root config switches no-generic-error off for any file', async () => {
    const eslintBlocks = offBlocks(await loadFlatConfig('eslint.config.ts'));
    const oxlintConfig: unknown = await parsePayload(
      readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'),
    );
    const oxlintBlocks = offBlocks(isRecord(oxlintConfig) ? asList(oxlintConfig['overrides']) : []);
    expect([eslintBlocks.length, oxlintBlocks.length]).toStrictEqual([0, 0]);
  });

  it('[YP-02] clean fixtures stay clean with the preset enabled', () => {
    for (const host of HOSTS) {
      const { result, findings: all } = runFor(key(host, 'clean'));
      const findings = blockingFindings(all);
      expect({ host, problems: hostRunProblems(result, CLEAN_RUN), findings }).toStrictEqual({
        host,
        problems: [],
        findings: [],
      });
    }
  });

  it('[YP-09] [regression] no lint fixture and no tool fixture gives a no-raw-throw finding', async () => {
    const rule = idFor('oxlint', 'no-raw-throw');
    for (const target of ['tools/fixtures', fixturesRoot]) {
      const { result, findings } = await runHost('oxlint', target);
      expect({
        target,
        problems: hostRunProblems(result, { status: 1 }),
        findings: findings.filter((finding) => finding.rule === rule),
      }).toStrictEqual({ target, problems: [], findings: [] });
    }
  });
});

describe('preset host verdicts', () => {
  it('[YP-04] findings from a crashed engine are not a completed run', () => {
    const rule = idFor('eslint', 'no-floating-op');
    const verdict = (status: number) => {
      const run = {
        result: syntheticRun({ status }),
        findings: [{ file: 'floating-op.ts', rule }],
      };
      return violationVerdict('eslint', run, 'floating-op.ts', rule);
    };
    expect(verdict(1)).toStrictEqual(completedViolation('eslint'));
    expect(verdict(137)).toStrictEqual({
      host: 'eslint',
      problems: ['exit status 137, expected 1'],
      reported: true,
    });
  });
});
