import { readFileSync } from 'node:fs';
import { expect, it } from '@rstest/core';
import { runRuleCases } from '../../../../lint/test/harness.ts';
import type { ValidCase } from '../../../../lint/test/harness.ts';
import { transientFlagRule } from '../../../../lint/src/rules/transient-flag.ts';

const REPO_ROOT = new URL('../../../../../', import.meta.url);
const REAL_LOCK_FILES: readonly (readonly [path: string, flags: number])[] = [
  ['packages/cli/src/airlocks/node.ts', 2],
  ['packages/tools/io/src/airlocks/git.ts', 1],
];
const realFiles: ValidCase[] = REAL_LOCK_FILES.map(([path]) => ({
  name: `[TF-20] [regression] the real airlocks of ${path} declare their transient flags`,
  code: readFileSync(new URL(path, REPO_ROOT), 'utf8'),
}));

it('[TF-20] [regression] each real airlock file holds readonly transient = false once per declared class', () => {
  for (const [path, flags] of REAL_LOCK_FILES) {
    const text = readFileSync(new URL(path, REPO_ROOT), 'utf8');
    expect(text.match(/readonly transient = false/g)).toHaveLength(flags);
  }
});

runRuleCases(
  'transient-flag',
  transientFlagRule,
  { valid: realFiles, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
