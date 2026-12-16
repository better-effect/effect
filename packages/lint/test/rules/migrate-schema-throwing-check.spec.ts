import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const HEAD = "import { Schema } from 'effect';";
const STRING = '<string>';
const NUMBER = '<number>';
const UNTYPED = '';

const sourceOf = (type: string, argument: string): string =>
  `${HEAD}\nconst check = Schema.makeFilter${type}(${argument});`;

const checkOf = (type: string, fn: string): string =>
  [
    `z.check${type}((ctx) => {`,
    `  const message = (${fn})(ctx.value);`,
    "  if (typeof message === 'string') {",
    "    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });",
    '  }',
    '})',
  ].join('\n');

interface Refined {
  readonly name: string;
  readonly messageId: string;
  readonly head?: string;
  readonly test: string;
  readonly message: string;
  readonly type?: string;
}

function refined({
  name,
  messageId,
  head = '(value)',
  test,
  message,
  type = STRING,
}: Refined): InvalidCase {
  return {
    name,
    code: sourceOf(type, `${head} => ${test} || ${message}`),
    errors: [report(messageId)],
    output: `${HEAD}\nconst check = z.refine${type}(${head} => ${test}, { error: ${message} });`,
  };
}

interface Checked {
  readonly name: string;
  readonly messageId: string;
  readonly body: string;
  readonly type?: string;
  readonly typed?: string;
}

function checked({ name, messageId, body, type = STRING, typed = 'string' }: Checked): InvalidCase {
  return {
    name,
    code: sourceOf(type, `(value) => ${body}`),
    errors: [report(messageId)],
    output: `${HEAD}\nconst check = ${checkOf(type, `(value: ${typed}) => ${body}`)};`,
  };
}

function kept(
  name: string,
  messageId: string,
  argument: string,
  type: string = STRING,
): InvalidCase {
  return { name, code: sourceOf(type, argument), errors: [report(messageId)], output: null };
}

const EXPLICIT_THROW = "{ if (value === '') { throw new Error('empty'); } return true; }";
const CAUGHT_PARSE =
  "(value) => { try { new URL(value); return true; } catch { return 'bad url'; } }";
const guarded = (block: string): string =>
  `{ try { ${block} } catch { return 'bad input'; } return value.length > 0 || 'empty'; }`;

const throwing: InvalidCase[] = [
  {
    name: '[CT-01] a check with an explicit throw is reported at the call and rewritten as before',
    code: sourceOf(STRING, `(value) => ${EXPLICIT_THROW}`),
    errors: [reportAt('autoFilterCheckThrows', 2, 15)],
    output: `${HEAD}\nconst check = ${checkOf(STRING, `(value: string) => ${EXPLICIT_THROW}`)};`,
  },
  {
    name: '[CT-02] a check that calls a helper is reported at the call and rewritten as before',
    code: sourceOf(STRING, "(value) => isEmail(value) || 'Invalid email'"),
    errors: [reportAt('autoFilterThrows', 2, 15)],
    output: `${HEAD}\nconst check = z.refine<string>((value) => isEmail(value), { error: 'Invalid email' });`,
  },
  refined({
    name: '[CT-03] a check that constructs an object can throw',
    messageId: 'autoFilterThrows',
    test: "new URL(value).protocol === 'https:'",
    message: "'https only'",
  }),
  refined({
    name: '[CT-04] a check that calls a global can throw',
    messageId: 'autoFilterThrows',
    test: 'JSON.parse(value) !== null',
    message: "'Invalid JSON'",
  }),
  refined({
    name: '[CT-05] a string method outside the safe list can throw',
    messageId: 'autoFilterThrows',
    test: "value.normalize('NFX') === value",
    message: "'not normalised'",
  }),
  refined({
    name: '[CT-06] a property read on an untyped parameter can throw',
    messageId: 'autoFilterThrows',
    test: 'value.length > 0',
    message: "'empty'",
    type: UNTYPED,
  }),
  refined({
    name: '[CT-06] a property read on an object parameter can throw',
    messageId: 'autoFilterThrows',
    test: "value.name !== ''",
    message: "'empty'",
    type: '<{ name: string }>',
  }),
  {
    name: '[CT-07] a check named by an identifier has no visible body and can throw',
    code: sourceOf(STRING, 'isEmail'),
    errors: [reportAt('fallbackFilterThrows', 2, 15)],
    output: null,
  },
  {
    name: '[CT-07] a check named by a member expression has no visible body and can throw',
    code: sourceOf(STRING, 'rules.isEmail'),
    errors: [reportAt('fallbackFilterThrows', 2, 15)],
    output: null,
  },
  kept(
    '[CT-08] a check that is left in place and calls helpers can throw',
    'fallbackFilterThrows',
    '(value) => test(value) || describe(value)',
  ),
  kept(
    '[CT-12] a throw in the handler of a try statement can throw',
    'fallbackFilterThrows',
    "(value) => { try { new URL(value); return true; } catch { throw new Error('bad url'); } }",
  ),
  refined({
    name: '[CT-13] a check with a nested function can throw',
    messageId: 'autoFilterThrows',
    test: "value.split(',').every((part) => part.length > 0)",
    message: "'empty part'",
  }),
  kept(
    '[CT-13] a function made inside a guarded block can throw',
    'fallbackFilterThrows',
    "(value) => { try { const parse = () => JSON.parse(value); return parse() !== null || 'bad'; } catch { return 'bad json'; } }",
  ),
  checked({
    name: '[CT-14] a binding written in a guarded block loses the proof of its type',
    messageId: 'autoFilterCheckThrows',
    body: guarded("value = JSON.parse('null');"),
  }),
  refined({
    name: '[CT-15] the name undefined may be shadowed and can throw',
    messageId: 'autoFilterThrows',
    test: 'value + undefined > 0',
    message: "'not positive'",
    type: NUMBER,
  }),
  refined({
    name: '[CT-23] a bigint division by zero can throw',
    messageId: 'autoFilterThrows',
    test: '1n / 0n === 1n',
    message: "'invalid'",
  }),
  refined({
    name: '[CT-23] a bigint added to a number can throw',
    messageId: 'autoFilterThrows',
    test: 'value + 1n > 0',
    message: "'not positive'",
    type: NUMBER,
  }),
  refined({
    name: '[CT-23] a regular expression literal counts as a check that can throw',
    messageId: 'autoFilterThrows',
    test: 'value !== /a/',
    message: "'bad'",
  }),
  kept(
    '[CT-24] an object pattern parameter runs a getter before the body',
    'fallbackFilterThrows',
    '({ value }) => true',
    '<{ value: string }>',
  ),
  refined({
    name: '[CT-24] an array pattern parameter iterates the input before the body',
    messageId: 'autoFilterThrows',
    head: '([value])',
    test: "value !== ''",
    message: "'empty'",
  }),
  refined({
    name: '[CT-24] a parameter default is evaluated before the body',
    messageId: 'autoFilterThrows',
    head: "(value = 'x')",
    test: 'value.length > 0',
    message: "'empty'",
  }),
  refined({
    name: '[CT-24] a rest parameter is not one plain identifier',
    messageId: 'autoFilterThrows',
    head: '(...value)',
    test: 'value.length > 0',
    message: "'empty'",
  }),
  kept(
    '[CT-25] a caught value compared with a primitive can throw',
    'fallbackFilterThrows',
    "(value) => { try { throw Symbol('input'); } catch (caught) { return caught > value || 'bad'; } }",
    NUMBER,
  ),
  kept(
    '[CT-25] a catch binding that shadows the parameter is not the parameter',
    'fallbackFilterThrows',
    "(value) => { try { throw Symbol('input'); } catch (value) { return value > 0 || 'bad'; } }",
    NUMBER,
  ),
  checked({
    name: '[CT-26] a direct eval in a guarded block can write the parameter',
    messageId: 'autoFilterCheckThrows',
    body: guarded("eval('value = null');"),
  }),
  checked({
    name: '[CT-26] a direct eval behind a type wrapper can write the parameter',
    messageId: 'autoFilterCheckThrows',
    body: guarded("(eval as (code: string) => void)('value = null');"),
  }),
  checked({
    name: '[CT-26] a var declaration in a guarded block redeclares the parameter',
    messageId: 'autoFilterCheckThrows',
    body: guarded('var value = null as unknown as string;'),
  }),
  checked({
    name: '[CT-26] a var declaration in a for head redeclares the parameter',
    messageId: 'autoFilterCheckThrows',
    body: guarded('for (var value of [null as unknown as string]) {}'),
  }),
  kept(
    '[CT-27] a local read by typeof before its declaration throws',
    'fallbackFilterThrows',
    "(value) => { if (typeof cached === 'undefined') return true; const cached = value; return cached === value; }",
  ),
  kept(
    '[CT-27] a read before a later declaration in an inner block is not the parameter',
    'fallbackFilterThrows',
    "(value) => { if (value !== '') { if (typeof value === 'string') return true; const value = 'x'; return value === 'x'; } return 'empty'; }",
  ),
  kept(
    '[CT-27] a local read inside its own declaration throws',
    'fallbackFilterThrows',
    "(value) => { const copy: string = copy ?? value; return copy !== ''; }",
  ),
];

const pure: InvalidCase[] = [
  kept(
    '[CT-09] [regression] a filter with no argument has no check to classify',
    'fallbackFilter',
    '',
  ),
  refined({
    name: '[CT-10] [regression] a length comparison on a string stays pure',
    messageId: 'autoFilter',
    test: 'value.length > 0',
    message: "'empty'",
  }),
  {
    name: '[CT-10] [regression] a chain of safe string methods stays pure',
    code: sourceOf(
      STRING,
      "(value) => (value.trim().startsWith('a') ? true : 'must start with a')",
    ),
    errors: [report('autoFilter')],
    output: `${HEAD}\nconst check = z.refine<string>((value) => value.trim().startsWith('a'), { error: 'must start with a' });`,
  },
  refined({
    name: '[CT-10] [regression] an optional call of a safe string method stays pure',
    messageId: 'autoFilter',
    test: "value?.includes('@')",
    message: "'Invalid email'",
  }),
  checked({
    name: '[CT-10] [regression] a block that returns a safe condition stays pure',
    messageId: 'autoFilterCheck',
    body: "{ return value.includes('@') || 'Invalid email'; }",
  }),
  checked({
    name: '[CT-10] [regression] a message built from the parameter stays pure',
    messageId: 'autoFilterCheck',
    body: 'value.length <= 10 || `Too long: ${value.length} characters`',
  }),
  refined({
    name: '[CT-10] [regression] a strict comparison on an untyped parameter stays pure',
    messageId: 'autoFilter',
    test: "value !== ''",
    message: "'empty'",
    type: UNTYPED,
  }),
  refined({
    name: '[CT-10] [regression] a number comparison stays pure',
    messageId: 'autoFilter',
    test: 'value > 0',
    message: "'must be positive'",
    type: NUMBER,
  }),
  refined({
    name: '[CT-10] [regression] arithmetic with void 0 on a number stays pure',
    messageId: 'autoFilter',
    test: 'value + void 0 > 0',
    message: "'not positive'",
    type: NUMBER,
  }),
  checked({
    name: '[CT-10] [regression] a plain identifier parameter with a literal body stays pure',
    messageId: 'autoFilterCheck',
    body: 'true',
  }),
  kept(
    '[CT-11] [regression] an exception caught inside the check stays pure',
    'fallbackFilter',
    CAUGHT_PARSE,
  ),
  kept(
    '[CT-25] [regression] a catch binding that is never read stays pure',
    'fallbackFilter',
    CAUGHT_PARSE.replace('catch {', 'catch (caught) {'),
  ),
  checked({
    name: '[CT-27] [regression] a local read after its declaration stays pure',
    messageId: 'autoFilterCheck',
    body: "{ const trimmed = value.trim(); if (trimmed === '') { return 'empty'; } return true; }",
  }),
];

runRuleCases(
  'migrate-schema-throwing-check',
  migrateSchemaRule,
  { valid: [], invalid: [...throwing, ...pure] },
  { hosts: ['eslint', 'oxlint'] },
);
