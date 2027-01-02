import { existsSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { PolishRequest } from '../src/polish.ts';
import { cleanupProjects, makeProject, writeTree } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  LATE_SOURCE,
  FIXED_SOURCE,
  USER_SOURCE,
  lateName,
  git,
  head,
  status,
  staged,
  subjects,
  committedFiles,
  fixBatch,
  expectBytes,
  dogfoodLine,
  STRICT_ONLY,
  drive,
  TEST_FILE,
  WEAKENED,
  FENCED,
  batchSubject,
} from './support/fix-agent-fixtures.ts';

const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

const AIRLOCK_FILE = 'src/a.spec.ts';

const SPEC_CONFIG = 'tsconfig.spec.json';

const KERNEL_HELPER = 'packages/kernel/test/support/classifying-airlock.ts';

const HELPER_SOURCE = 'export const classifyingAirlock = 0;\n';

const COMPANION_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
  'better-effect': { companions: { [AIRLOCK_RULE]: [KERNEL_HELPER] } },
});

const HELPER_CHANGED = 'export const classifyingAirlock = 1;\n';

const SPEC_BASE = JSON.stringify({ extends: './tsconfig.json' });

const SPEC_REFERENCED = JSON.stringify({
  extends: './tsconfig.json',
  references: [{ path: 'packages/kernel/tsconfig.spec.json' }],
});

const AIRLOCK_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  '',
].join('\n');

const AIRLOCK_AND_LATE = [
  "import { airlock } from '@better-effect/core';",
  "import { Schedule } from 'effect/Schedule';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  'export const later = Schedule;',
  '',
].join('\n');

const AIRLOCK_FIXED = 'export const subject = 1;\n';

const AIRLOCK_FILES: Readonly<Record<string, string>> = {
  'package.json': COMPANION_PACKAGE,
  [AIRLOCK_FILE]: AIRLOCK_SOURCE,
  [SPEC_CONFIG]: SPEC_BASE,
  [KERNEL_HELPER]: HELPER_SOURCE,
};

function commitInCheckout(request: PolishRequest): void {
  git(request.repo, 'add', '-A');
  git(request.repo, 'commit', '-q', '-m', 'harness commit');
}

afterAll(cleanupProjects);

describe('check --fix: what a batch may bring back', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag23Cases: readonly [string, Record<string, string>, readonly string[], string][] = [
    [
      'a file outside the scope',
      { 'src/other.ts': USER_SOURCE },
      [lateName(1)],
      'outside the scope: src/other.ts',
    ],
    ['a weakened test', { [TEST_FILE]: WEAKENED }, [], `fence violated: ${TEST_FILE}`],
  ];

  for (const [title, edit, scope, reason] of ag23Cases) {
    it(`[AG-23] a harness that commits ${title} is still seen`, async () => {
      const { dir, base, text } = await drive({
        files: FENCED,
        scope,
        act: async (request) => {
          await fixBatch(request);
          await writeTree(request.repo, edit);
          commitInCheckout(request);
        },
      });
      expect(text).toContain(reason);
      expect([head(dir), status(dir)]).toStrictEqual([base, '']);
    });
  }

  it('[AG-23] a good edit that the harness committed is published as one commit', async () => {
    const { dir, base, outcome } = await drive({
      act: async (request) => {
        await fixBatch(request);
        commitInCheckout(request);
      },
    });
    expect([outcome.exitCode, subjects(dir)]).toStrictEqual([0, ['base', batchSubject(1, 1, 0)]]);
    expect(git(dir, 'rev-parse', 'HEAD^@').trim()).toBe(base);
    await expectBytes(dir, { [lateName(1)]: FIXED_SOURCE });
  });

  it('[AG-24] [regression] a batch that turns a file into a link out of the project is dropped', async () => {
    const outside = await makeProject({ 'out.ts': FIXED_SOURCE });
    const { dir, base, outcome, text } = await drive({
      act: async (request) => {
        await rm(join(request.repo, lateName(1)));
        await symlink(join(outside, 'out.ts'), join(request.repo, lateName(1)));
      },
    });
    const refusedLink = outcome.lines.some(
      (line) =>
        line.includes('batch 1') &&
        line.includes(lateName(1)) &&
        /outside (?:the )?project|symlink|symbolic link/i.test(line),
    );
    expect(refusedLink, text).toBe(true);
    expect(text).not.toContain('batch 1 stopped: no progress');
    expect([outcome.exitCode, head(dir), status(dir), staged(dir)]).toStrictEqual([
      1,
      base,
      '',
      '',
    ]);
    await expectBytes(dir, { [lateName(1)]: LATE_SOURCE });
    await expectBytes(outside, { 'out.ts': FIXED_SOURCE });

    const control = await drive();
    expect(control.outcome.exitCode).toBe(0);
    expect(subjects(control.dir)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
    await expectBytes(control.dir, { [lateName(1)]: FIXED_SOURCE });
  });

  it('[AG-37] a batch that changes the project config and the kernel helper is kept', async () => {
    const { dir, requests, outcome } = await drive({
      files: AIRLOCK_FILES,
      scope: [AIRLOCK_FILE],
      act: async (request) =>
        writeTree(request.repo, {
          [AIRLOCK_FILE]: AIRLOCK_FIXED,
          [SPEC_CONFIG]: SPEC_REFERENCED,
          [KERNEL_HELPER]: HELPER_CHANGED,
        }),
    });
    expect(outcome.lines).toContain(
      `check --fix: this batch may also change: ${KERNEL_HELPER}, ${SPEC_CONFIG}`,
    );
    expect(outcome.lines).toContain(dogfoodLine([2, 0, 2, 0], STRICT_ONLY));
    expect([outcome.exitCode, requests.length, subjects(dir)]).toStrictEqual([
      0,
      1,
      ['base', batchSubject(1, 2, 0)],
    ]);
    expect(committedFiles(dir).toSorted()).toStrictEqual([
      KERNEL_HELPER,
      AIRLOCK_FILE,
      SPEC_CONFIG,
    ]);
    await expectBytes(dir, { [SPEC_CONFIG]: SPEC_REFERENCED, [KERNEL_HELPER]: HELPER_CHANGED });
  });

  it('[AG-38] a companion that is missing is named and the other findings still run', async () => {
    const { [SPEC_CONFIG]: absent, ...files } = AIRLOCK_FILES;
    expect(absent).toBeDefined();
    let calls = 0;
    const { dir, requests, outcome } = await drive({
      files: { ...files, [AIRLOCK_FILE]: AIRLOCK_AND_LATE },
      scope: [AIRLOCK_FILE],
      act: async (request) => {
        calls += 1;
        if (calls === 1) {
          await writeTree(request.repo, { [AIRLOCK_FILE]: AIRLOCK_FIXED, [SPEC_CONFIG]: '{}\n' });
          return;
        }
        await writeTree(request.repo, { [AIRLOCK_FILE]: AIRLOCK_SOURCE });
      },
    });
    expect(outcome.lines).toContain(
      `check --fix: batch 1 stopped: outside the scope: ${SPEC_CONFIG} (needed by ${AIRLOCK_RULE})`,
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]?.batch).toContain(`${AIRLOCK_FILE}:4: `);
    expect(requests[1]?.batch).toContain(`${AIRLOCK_FILE}:2: `);
    expect(requests[1]?.batch).not.toContain(`${AIRLOCK_FILE}:4: `);
    const reason = `batch 1: outside the scope: ${SPEC_CONFIG} (needed by ${AIRLOCK_RULE})`;
    expect(outcome.lines.at(-1)).toBe(
      dogfoodLine([3, 0, 1, 2], STRICT_ONLY).replace(' presets=', ` dropped="${reason}" presets=`),
    );
    expect(subjects(dir)).toStrictEqual(['base', batchSubject(2, 3, 2)]);
    expect(existsSync(join(dir, SPEC_CONFIG))).toBe(false);
    await expectBytes(dir, { [AIRLOCK_FILE]: AIRLOCK_SOURCE });
  });
});
