import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../../../../lint/test/harness.ts';
import type { InvalidCase, ValidCase } from '../../../../lint/test/harness.ts';
import { unwrapAtEdgesRule } from '../../../../lint/src/rules/unwrap-at-edges.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';
import { gateBlocks, SCOPES } from '../support/repo-lint.ts';

const RULE_NAME = 'unwrap-at-edges';
const RULE_ID = `@better-effect/${RULE_NAME}`;
const CHANGED_OPTIONS: unknown[] = gateBlocks('eslint', 'changed', []).flatMap((block) => {
  const entry = block.rules[RULE_ID];
  return entry === undefined || typeof entry === 'string' ? [] : entry.slice(1);
});

const unwrapFrom = (specifier: string): string =>
  `import { unwrap } from '${specifier}';\nunwrap(1);`;

const reported = (name: string, filename: string, specifier: string): InvalidCase => ({
  name,
  filename,
  code: unwrapFrom(specifier),
  options: CHANGED_OPTIONS,
  errors: [{ messageId: 'unwrapOutsideEdge' }],
});

const invalid: readonly InvalidCase[] = [
  reported(
    '[UWMR-01] an unwrap imported from the kernel result module is reported outside the kernel',
    'packages/core/test/a.spec.ts',
    '../../kernel/src/result.ts',
  ),
  reported(
    '[UWMR-02] an unwrap imported from the kernel entry by a relative path is reported',
    'packages/core/test/a.spec.ts',
    '../../kernel/src/index.ts',
  ),
  reported(
    '[UWMR-03][regression] an unwrap imported from the core entry by a relative path is reported',
    'packages/cache/test/a.spec.ts',
    '../../core/src/index.ts',
  ),
];

const valid: readonly ValidCase[] = [
  {
    name: '[UWMR-04][regression] a spec of the kernel may call the unwrap of the kernel result module',
    filename: 'packages/kernel/test/a.spec.ts',
    code: unwrapFrom('../src/result.ts'),
    options: CHANGED_OPTIONS,
  },
];

runRuleCases(
  RULE_NAME,
  unwrapAtEdgesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: REPOSITORY_ROOT },
);

describe('[unwrap-modules-repo] the unwrap modules of the repository config', () => {
  it('[UWMR-05] each unwrap module is a source file of the repository', () => {
    const missing = SCOPES['unwrap-modules'].filter(
      (module) => !existsSync(path.join(REPOSITORY_ROOT, `${module}.ts`)),
    );
    expect(SCOPES['unwrap-modules'].length).toBeGreaterThan(0);
    expect(missing).toStrictEqual([]);
  });
});
