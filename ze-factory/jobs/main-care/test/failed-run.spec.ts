import { describe, expect, it } from '@rstest/core';
import { failedKeysOf } from '../src/failed-run.ts';
import {
  CHANGED_LINT_LOG,
  HVQ_206_LOG,
  RC_09_LOG,
  TYPECHECK_LOG,
  UPSTREAM_FETCH_LOG,
} from './fixtures/queue-logs.ts';

const keys = (log: string, step = 'Unit tests (nx)'): readonly string[] =>
  failedKeysOf(log, step).map(({ key }) => key);

const task = (lines: readonly string[]): string =>
  ['##[group]❌ > nx run lint:test', ...lines, '##[endgroup]'].join('\n');

describe('failed keys of a log', () => {
  it('[QFK-01] the HVQ-206 log gives its test id and names the spec (valid)', () => {
    const found = failedKeysOf(HVQ_206_LOG, 'Unit tests (nx)');
    expect(found.map(({ key }) => key)).toStrictEqual(['test zf-heavy-queue:test HVQ-206']);
    expect(found[0]?.paths).toContain('test/stop-replay.spec.ts');
  });

  it('[QFK-02] the RC-09 log gives two keys, and a describe text in brackets gives no id (valid)', () => {
    expect(keys(RC_09_LOG)).toStrictEqual([
      'test tools-repo-checks:test RC-09',
      'test tools-repo-checks:test RCV-08',
    ]);
  });

  it('[QFK-03] a test with no id gives the path and the title, cut to 80 characters (valid)', () => {
    const title = 't'.repeat(90);
    expect(keys(task([` FAIL  test/a.spec.ts > reads > ${title}`]))).toStrictEqual([
      `test lint:test test/a.spec.ts > ${'t'.repeat(80)}`,
    ]);
    expect(keys(task([' FAIL  test/a.spec.ts']))).toStrictEqual(['test lint:test test/a.spec.ts']);
  });

  it('[QFK-04] the zf-cli typecheck gives one gate key and names the source file (valid)', () => {
    const found = failedKeysOf(TYPECHECK_LOG, 'Affected projects (pnpm nx affected -t l)');
    expect(found.map(({ task: name, kind }) => [kind, name])).toStrictEqual([
      ['gate', 'zf-cli:typecheck'],
    ]);
    expect(found[0]?.paths).toContain('ze-factory/apps/cli/src/cli-config-known-table.ts');
  });

  it('[QFK-05] a failed job with no failed task gives the step key with no command text (valid)', () => {
    expect(keys('nothing failed here', 'Runtime smoke (pnpm nx run tools:runtime)')).toStrictEqual([
      'step Runtime smoke',
    ]);
    expect(keys(UPSTREAM_FETCH_LOG, 'Run ./.github/actions/setup')).toStrictEqual([
      'step Run ./.github/actions/setup',
    ]);
  });

  it('[QFK-06] the step "Every job succeeded" gives no key (invalid)', () => {
    expect(keys(CHANGED_LINT_LOG, 'Every job succeeded')).toStrictEqual([]);
  });

  it('[QFK-07] time stamps, colour codes, a byte order mark and Windows line ends change no key (exceptional)', () => {
    const noisy = `\uFEFF2026-12-24T10:34:50.3544444Z \u001B[31m##[group]❌ > nx run lint:test\u001B[0m\r\n2026-12-24T10:34:50.3548232Z  \u001B[1mFAIL\u001B[0m  test/a.spec.ts > [AB-1] reads\r`;
    expect(keys(noisy)).toStrictEqual(['test lint:test AB-1']);
  });

  it('[QFK-08] a passed group, a passed line and a "Running:" line give no key (invalid)', () => {
    const log = [
      '##[group]✅ > nx run zf-heavy-queue:test',
      ' FAIL  test/a.spec.ts > [HVQ-206] inside a passed group',
      '##[endgroup]',
      task([' ✓ [HVQ-206] passed', 'Running: test/a.spec.ts > [HVQ-206] waits']),
    ].join('\n');
    expect(keys(log)).toStrictEqual(['gate lint:test']);
  });

  it('[QFK-09] an empty log and a log that ends inside a group give what they hold (exceptional)', () => {
    expect(keys('', 'Docs samples (pnpm)')).toStrictEqual(['step Docs samples']);
    expect(keys('##[group]❌ > nx run lint:test\n FAIL  test/a.spec.ts > [AB-1] x')).toStrictEqual([
      'test lint:test AB-1',
    ]);
  });

  it('[QFK-10] the same test twice in one log gives one key (valid)', () => {
    const line = ' FAIL  test/a.spec.ts > [AB-1] reads';
    expect(keys(task([line, line]))).toStrictEqual(['test lint:test AB-1']);
  });

  it('[QFK-11] a gate names each file of its output, also the one after 900 others (valid)', () => {
    const lines = Array.from(
      { length: 900 },
      (_, at) => ` - src/old-${String(at)}.ts [5:1 - 13:4]`,
    );
    const found = failedKeysOf(task([...lines, ' - src/own.ts [5:1 - 13:4]']), 'Gates');
    expect(found[0]?.paths).toHaveLength(901);
    expect(found[0]?.paths).toContain('src/own.ts');
    expect(found[0]?.key).toBe('gate lint:test');
  });

  it('[QFK-12] a gate key holds the first error line in the order of the text, with no line number, so that the order of the output changes nothing (valid)', () => {
    const one = (at: number) => `src/a.ts:${String(at)}:7 - error TS2741: A \`b\` is missing`;
    const two = 'src/b.ts:1:1 - error TS2322: C';
    const wanted = ["gate lint:test src/a.ts - error TS2741: A 'b' is missing"];
    expect(keys(task([one(1), two]))).toStrictEqual(wanted);
    expect(keys(task([two, one(90)]))).toStrictEqual(wanted);
  });

  it('[QFK-13] a key has no blank at its end after the cut and no backtick from a path (invalid)', () => {
    for (const blank of [' ', '\u00A0']) {
      const title = `${'a'.repeat(79)}${blank}and more`;
      expect(keys(task([` FAIL  test/a\`b.spec.ts > ${title}`]))).toStrictEqual([
        `test lint:test test/a'b.spec.ts > ${'a'.repeat(79)}`,
      ]);
    }
  });

  it('[QFK-14] [regression] changed-lint uses the alphabetically first error without its location', () => {
    const file = 'ze-factory/adapters/host-node/src/detached-jobs.ts';
    const error =
      '@typescript-eslint/no-unsafe-assignment Unsafe assignment of an error typed value.';
    const found = failedKeysOf(CHANGED_LINT_LOG, 'Changed lint');
    expect(found.map(({ key }) => key)).toStrictEqual([
      `gate tools:changed-lint ${file} ${error.slice(0, 80)}`,
    ]);
    expect(found[0]?.paths).toStrictEqual([file]);
  });
});
