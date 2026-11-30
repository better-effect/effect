/*
# Feature: migrate-run rewrites `Effect.runSync(<call of an op>)` when the CLI hints that the callee is an op (T-1410)

The rule sees one file. `Effect.runSync(requireKey(k))` with an imported `requireKey` is not decidable there (T-1316), so it reports `fallbackRunSync`. The CLI importer scan knows the exporting file and passes the names of imported functions that are ops as the rule option `opImports`.

Scenario: a hinted op in a synchronous test callback is run and the callback becomes async
  Given the option `{ opImports: ['requireKey'] }` and `it('keys', () => { expect(Effect.runSync(requireKey(' k '))).toBe('k'); })`
  When the rule runs with --fix
  Then the call becomes `unwrap(await run(requireKey(' k '), {}))` and the callback becomes `async () =>`

Scenario: a hinted op in a `toThrow` assertion becomes a rejects assertion
  Given the option and `expect(() => Effect.runSync(requireKey(k))).toThrow(/x/)` in a synchronous `it` callback
  When the rule runs with --fix
  Then the statement becomes `await expect(run(requireKey(k), {}).then(unwrap)).rejects.toThrow(/x/)` and the `it` callback becomes async

Scenario: an already async callback is not touched except for the site
  Given the option and the same assertion in `it('x', async () => { ... })`
  Then only the statement changes

Scenario: a function expression callback of `test` becomes `async function`
  Given the option and `test('x', function () { expect(Effect.runSync(requireKey(k))).toBe('k'); })`
  Then the callback becomes `async function () {`

Scenario: no hint keeps the fallback (invalid)
  Given no option and the same site
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: a function whose async-ness is not safe to change keeps the fallback (exceptional)
  Given the option and a site in an exported sync function, in the callback of `items.map(...)`, under `.not.toThrow()`, or in a generator `it` callback, or in an `it` callback with a `done` parameter
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: a callee that is not a hinted bare name keeps the fallback (exceptional)
  Given the option `{ opImports: ['requireKey'] }` and `Effect.runSync(other(k))` or `Effect.runSync(svc.requireKey(k))`
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: the output is stable (idempotent)
  Given the rewritten output of any scenario above
  Then the rule reports nothing on it

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const HINT = [{ opImports: ['requireKey'] }];
const FILE = 'src/sample.test.ts';

/** A hinted site that keeps the typed fallback and changes nothing. */
const stays = (name: string, code: string): InvalidCase => ({
  name: `[migrate-run][T-1410] ${name}`,
  code: withHeader(code),
  options: HINT,
  filename: FILE,
  errors: [report('fallbackRunSync')],
  output: null,
});

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1410] a hinted op that is already run is left alone',
    code: withHeader(
      lines(
        "it('x', async () => {",
        '  expect(unwrap(await run(requireKey(k), {}))).toBe(k);',
        '});',
      ),
    ),
    options: HINT,
    filename: FILE,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1410] a hinted op in a synchronous test callback is run and the callback becomes async',
    code: withHeader(
      lines("it('keys', () => {", "  expect(Effect.runSync(requireKey(' k '))).toBe('k');", '});'),
    ),
    options: HINT,
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "it('keys', async () => {",
        "  expect(unwrap(await run(requireKey(' k '), {}))).toBe('k');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1410] a hinted op under toThrow becomes a rejects assertion and the callback async',
    code: withHeader(
      lines(
        "it('refuses', () => {",
        '  expect(() => Effect.runSync(requireKey(k))).toThrow(/test-mode key/);',
        '});',
      ),
    ),
    options: HINT,
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "it('refuses', async () => {",
        '  await expect(run(requireKey(k), {}).then(unwrap)).rejects.toThrow(/test-mode key/);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1410] an already async callback only changes the site',
    code: withHeader(
      lines(
        "it('refuses', async () => {",
        '  expect(() => Effect.runSync(requireKey(k))).toThrow(/x/);',
        '});',
      ),
    ),
    options: HINT,
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "it('refuses', async () => {",
        '  await expect(run(requireKey(k), {}).then(unwrap)).rejects.toThrow(/x/);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1410] a function expression callback of test becomes async function',
    code: withHeader(
      lines(
        "test('keys', function () {",
        "  expect(Effect.runSync(requireKey(k))).toBe('k');",
        '});',
      ),
    ),
    options: HINT,
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "test('keys', async function () {",
        "  expect(unwrap(await run(requireKey(k), {}))).toBe('k');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1410] a lifecycle hook callback becomes async',
    code: withHeader(lines('beforeEach(() => {', '  Effect.runSync(requireKey(k));', '});')),
    options: HINT,
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines('beforeEach(async () => {', '  unwrap(await run(requireKey(k), {}));', '});'),
    ),
  },
  {
    name: '[migrate-run][T-1410] two sites in one synchronous callback are fixed one per pass',
    code: withHeader(
      lines(
        "it('keys', () => {",
        "  expect(Effect.runSync(requireKey('a'))).toBe('a');",
        "  expect(Effect.runSync(requireKey('b'))).toBe('b');",
        '});',
      ),
    ),
    options: HINT,
    filename: FILE,
    followUp: true,
    errors: [report('autoRun'), report('autoRun')],
    output: withHeader(
      lines(
        "it('keys', async () => {",
        "  expect(unwrap(await run(requireKey('a'), {}))).toBe('a');",
        "  expect(Effect.runSync(requireKey('b'))).toBe('b');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1410] without the hint the fallback stays',
    code: withHeader(
      lines("it('keys', () => {", "  expect(Effect.runSync(requireKey('a'))).toBe('a');", '});'),
    ),
    filename: FILE,
    errors: [report('fallbackRunSync')],
    output: null,
  },
  stays(
    'an exported synchronous function keeps the fallback',
    'export function load(k: string) { return Effect.runSync(requireKey(k)); }',
  ),
  stays('a top level call keeps the fallback', 'export const v = Effect.runSync(requireKey(k));'),
  stays(
    'the callback of an array method keeps the fallback',
    lines(
      "it('x', () => {",
      '  const all = items.map(() => Effect.runSync(requireKey(k)));',
      '  expect(all).toEqual([]);',
      '});',
    ),
  ),
  stays(
    'a negated toThrow keeps the fallback',
    lines("it('x', () => {", '  expect(() => Effect.runSync(requireKey(k))).not.toThrow();', '});'),
  ),
  stays(
    'a describe callback keeps the fallback',
    lines("describe('x', () => {", '  Effect.runSync(requireKey(k));', '});'),
  ),
  stays(
    'a callback with a done parameter keeps the fallback',
    lines("it('x', (done) => {", '  Effect.runSync(requireKey(k));', '  done();', '});'),
  ),
  stays(
    'a generator callback keeps the fallback',
    lines("it('x', function* () {", '  Effect.runSync(requireKey(k));', '});'),
  ),
  stays(
    'a callee that is not a hinted name keeps the fallback',
    lines("it('x', () => {", '  Effect.runSync(other(k));', '});'),
  ),
  stays(
    'a member callee keeps the fallback',
    lines("it('x', () => {", '  Effect.runSync(svc.requireKey(k));', '});'),
  ),
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
