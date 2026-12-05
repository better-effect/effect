import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedSuggestion } from '../support/cases.ts';

const NAME = 'unwrap-at-edges';
const IN_OP = 'unwrapInOp';
const FILE = 'src/f.ts';
const OP_IMPORT = "import { op, run, unwrap } from '@better-effect/core';";
const ALIASED_IMPORT = "import { op, run, unwrap as open } from '@better-effect/core';";
const OP_CALL = 'unwrap(await run(g(), {}))';
const RETURNED = `return ${OP_CALL};`;
const OFFERED = 'await use(g())';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const arrow = (body: string): string => `export const f = op()(async ({ use }) => ${body});`;
const block = (...body: readonly string[]): readonly string[] => [
  'export const f = op()(async ({ use }) => {',
  ...body,
  '});',
];
const context = (...body: readonly string[]): readonly string[] => [
  'export const f = op()(async (ctx) => {',
  ...body,
  '});',
];

const reported = (
  title: string,
  code: string,
  suggestions: readonly ExpectedSuggestion[],
): InvalidCase => ({
  name: `${title}: ${code.split('\n').slice(1).join(' ')}`,
  filename: FILE,
  code,
  errors: [reportWithSuggestions(IN_OP, suggestions)],
});

const withheld = (title: string, ...rows: readonly string[]): InvalidCase =>
  reported(title, lines(OP_IMPORT, ...rows), []);

const offered = (
  title: string,
  imported: string,
  written: string,
  ...rows: readonly string[]
): InvalidCase => {
  const code = lines(imported, ...rows);
  return reported(title, code, [{ messageId: 'useUse', output: code.replace(written, OFFERED) }]);
};

const SHADOWED_RUN = '[UE-16] a nearer binding named run withholds the suggestion';
const SHADOWED_CONTEXT = '[UE-17] a nearer binding of the op context withholds the suggestion';
const WRITTEN_CONTEXT = '[UE-18] a context binding that is written withholds the suggestion';
const HELD = '[UE-19] a position that would bind differently withholds the suggestion';
const SEQUENCE = '[UE-20] a sequence expression given to run withholds the suggestion';
const PLAIN = '[UE-21][regression] an unshadowed call still offers use';
const SHADOWED_UNWRAP = '[UE-22] a nearer binding named unwrap withholds the suggestion';
const DEFAULTED = '[UE-23][regression] a context parameter with a default withholds the suggestion';
const ALIASED = '[UE-24][regression] an aliased unwrap of core still offers use';

const UNSAFE_PARENTS: readonly string[] = [
  `${OP_CALL}.name`,
  `${OP_CALL}()`,
  `${OP_CALL}\`t\``,
  `${OP_CALL}!`,
  `${OP_CALL} ** 2`,
  `class extends ${OP_CALL} {}`,
];

const invalid: readonly InvalidCase[] = [
  withheld(
    SHADOWED_RUN,
    ...block('  const run = async (x: unknown, y: unknown) => x;', `  ${RETURNED}`),
  ),
  withheld(SHADOWED_RUN, arrow(`[h].map(async (run) => ${OP_CALL})`)),
  withheld(SHADOWED_CONTEXT, ...block(`  { const use = other; ${RETURNED} }`)),
  withheld(
    SHADOWED_CONTEXT,
    `export const f = op()(async (ctx) => [other].map(async (ctx) => ${OP_CALL}));`,
  ),
  withheld(WRITTEN_CONTEXT, ...block('  use = other;', `  ${RETURNED}`)),
  withheld(WRITTEN_CONTEXT, ...context(`  const v = ${OP_CALL};`, '  ctx = other;', '  return v;')),
  withheld(WRITTEN_CONTEXT, ...block('  ({ use } = other);', `  ${RETURNED}`)),
  ...UNSAFE_PARENTS.map((expression) => withheld(HELD, arrow(expression))),
  withheld(SEQUENCE, arrow('unwrap(await run((note(), g()), {}))')),
  offered(PLAIN, OP_IMPORT, OP_CALL, arrow(OP_CALL)),
  withheld(SHADOWED_UNWRAP, ...block('  const unwrap = close;', `  ${RETURNED}`)),
  withheld(SHADOWED_UNWRAP, arrow(`[close].map(async (unwrap) => ${OP_CALL})`)),
  withheld(DEFAULTED, `export const f = op()(async ({ use } = fallback) => ${OP_CALL});`),
  withheld(DEFAULTED, `export const f = op()(async (ctx = other) => ${OP_CALL});`),
  offered(ALIASED, ALIASED_IMPORT, 'open(await run(g(), {}))', arrow('open(await run(g(), {}))')),
];

runRuleCases(NAME, unwrapAtEdgesRule, { valid: [], invalid }, { hosts: ['eslint', 'oxlint'] });
