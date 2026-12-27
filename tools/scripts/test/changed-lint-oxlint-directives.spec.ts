import { afterAll, describe, expect, it } from '@rstest/core';
import {
  FLOATING,
  MEMO,
  PROCESS_TIMEOUT_MS,
  createFixtures,
  expectFindings,
  expectPass,
} from './support/changed-lint.ts';

const { changed, cleanup, run } = createFixtures();

afterAll(cleanup);

describe('[changed-lint] oxlint directive comments', () => {
  it(
    '[CO-01] an oxlint next-line comment silences a repository rule',
    () => {
      const source = FLOATING.replace(
        "op('load')",
        "// oxlint-disable-next-line @better-effect/no-floating-op -- this call is intentional\nop('load')",
      );
      expectPass(run(changed({ [MEMO]: source })), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CO-02] an oxlint block comment silences a repository rule',
    () => {
      const source = [
        '/* oxlint-disable @better-effect/no-floating-op -- this call is intentional */',
        FLOATING.trimEnd(),
        '/* oxlint-enable @better-effect/no-floating-op */',
        '',
      ].join('\n');
      expectPass(run(changed({ [MEMO]: source })), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CO-03] [regression] a repository rule is reported when no directive is present',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: FLOATING })), 1);
      expect(findings.some((line) => line.includes('@better-effect/no-floating-op'))).toBe(true);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CO-04] [regression] an oxlint directive for a borrowed rule does not silence ESLint',
    () => {
      const source = [
        'export function drop(flag: boolean): void {',
        '  /* oxlint-disable no-empty -- this block is intentional */',
        '  if (flag) {}',
        '  /* oxlint-enable no-empty */',
        '}',
        '',
      ].join('\n');
      const findings = expectFindings(run(changed({ [MEMO]: source })), 1);
      expect(findings.some((line) => line.includes(' no-empty '))).toBe(true);
    },
    PROCESS_TIMEOUT_MS,
  );
});
