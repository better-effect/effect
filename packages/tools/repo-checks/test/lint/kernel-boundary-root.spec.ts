import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runRuleCases } from '../../../../lint/test/harness.ts';
import type { ValidCase } from '../../../../lint/test/harness.ts';
import { kernelBoundaryRule } from '../../../../lint/src/rules/kernel-boundary.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const clean = (name: string, filename: string): ValidCase => ({
  name,
  filename,
  code: readFileSync(path.join(REPOSITORY_ROOT, filename), 'utf8'),
});

const valid: readonly ValidCase[] = [
  clean(
    '[KB-3126-01][regression] the removed exports check keeps the kernel boundary',
    'packages/cli/src/check/removed-exports.ts',
  ),
  clean(
    '[KB-3126-02][regression] the doc mentions check keeps the kernel boundary',
    'packages/cli/src/check/doc-mentions.ts',
  ),
  clean(
    '[KB-3126-03] the catalogue generator keeps the kernel boundary',
    'packages/lint/scripts/catalogue/gen-catalogue.ts',
  ),
  clean(
    '[KB-3126-04][regression] the unused directives spec keeps the kernel boundary',
    'tools/lint-fixtures/test/unused-directives.spec.ts',
  ),
  clean(
    '[KB-3126-05][regression] the deferred call fixture keeps the kernel boundary',
    'tools/lint-fixtures/clean/deferred-call.ts',
  ),
  clean(
    '[KB-3126-06][regression] the one way forms fixture keeps the kernel boundary',
    'tools/lint-fixtures/clean/one-way-forms.ts',
  ),
  clean(
    '[KB-3126-07][regression] the caught cause fixture keeps the kernel boundary',
    'tools/lint-fixtures/clean/caught-cause.ts',
  ),
];

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  { valid, invalid: [] },
  { hosts: ['oxlint'], cwd: REPOSITORY_ROOT },
);
