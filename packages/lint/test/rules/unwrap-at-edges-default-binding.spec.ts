import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';

const NAME = 'unwrap-at-edges';
const FILE = 'src/f.ts';
const OP_IMPORT = "import { op, run, unwrap } from '@better-effect/core';";
const RUN_ONLY_IMPORT = "import { op, run } from '@better-effect/core';";
const OP_CALL = 'unwrap(await run(g(), {}))';

const SHADOWED = '[UE-25] a nearer binding named unwrap is not the unwrap of core';
const UNIMPORTED =
  '[UE-25][regression] a function named unwrap with no import of the core unwrap is not judged';
const UNSAFE = '[UE-26][regression] a position that would bind differently reports with no use';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const arrow = (body: string): string => `export const f = op()(async ({ use }) => ${body});`;
const block = (...body: readonly string[]): readonly string[] => [
  'export const f = op()(async ({ use }) => {',
  ...body,
  '});',
];

const allowed = (title: string, ...rows: readonly string[]): ValidCase => {
  const code = lines(...rows);
  return { name: `${title}: ${rows.slice(1).join(' ')}`, filename: FILE, code };
};

const withheld = (title: string, ...rows: readonly string[]): InvalidCase => ({
  name: `${title}: ${rows.join(' ')}`,
  filename: FILE,
  code: lines(OP_IMPORT, ...rows),
  errors: [reportWithSuggestions('unwrapInOp', [])],
});

const valid: readonly ValidCase[] = [
  allowed(SHADOWED, OP_IMPORT, ...block('  const unwrap = close;', `  return ${OP_CALL};`)),
  allowed(SHADOWED, OP_IMPORT, arrow(`[close].map(async (unwrap) => ${OP_CALL})`)),
  allowed(
    UNIMPORTED,
    RUN_ONLY_IMPORT,
    'function unwrap(value: unknown, extra: unknown): unknown { return value ?? extra; }',
    arrow(OP_CALL),
  ),
];

const invalid: readonly InvalidCase[] = [
  withheld(UNSAFE, arrow(`new (${OP_CALL})()`)),
  withheld(UNSAFE, arrow(`${OP_CALL}<string>`)),
  withheld(UNSAFE, ...block(`  @${OP_CALL}`, '  class Box {}', '  return Box;')),
];

runRuleCases(NAME, unwrapAtEdgesRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
