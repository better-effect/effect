import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';

const HEADER = "import { Option } from 'effect';\n";
const TAGGED_TYPE = "{ kind: 'some'; value: string | undefined } | { kind: 'none' }";
const TAGGED_SOME = "{ kind: 'some' as const, value: 'x' }";

const rewrite = (
  name: string,
  before: string,
  after: string,
  ...messageIds: string[]
): InvalidCase => ({
  name,
  code: `${HEADER}${before}`,
  errors: messageIds.map((messageId) => report(messageId)),
  output: `${HEADER}${after}`,
});

const onPlain = (name: string, before: string, after: string, messageId: string): InvalidCase =>
  rewrite(
    name,
    `declare const a: Option.Option<string>;\n${before}`,
    `declare const a: string | undefined;\n${after}`,
    'autoType',
    messageId,
  );

const onInfer = (name: string, before: string, after: string): InvalidCase =>
  rewrite(
    name,
    `type U<T> = T extends Option.Option<${before}> ? X : never;`,
    `type U<T> = T extends ${after} | undefined ? X : never;`,
    'autoType',
  );

const LOOKALIKE = "import type { Maybe } from 'side-effects';\ndeclare const m: Maybe<string>;\n";

const operandCases: InvalidCase[] = [
  onPlain(
    '[OG-02] a getOrElse that is the tag of a template keeps the tag on the coalescing',
    'export const r = Option.getOrElse(a, () => String)`t`;',
    'export const r = (a ?? String)`t`;',
    'autoGetOrElse',
  ),
  onPlain(
    '[OG-03] an isSome that is the tag of a template keeps the tag on the comparison',
    'export const r = Option.isSome(a)`t`;',
    'export const r = (a !== undefined)`t`;',
    'autoTest',
  ),
  onPlain(
    '[OG-04] a getOrElse that a class extends is parenthesised',
    'class C extends Option.getOrElse(a, () => Object) {}',
    'class C extends (a ?? Object) {}',
    'autoGetOrElse',
  ),
  onPlain(
    '[OG-05] a getOrElse that a class expression extends is parenthesised',
    'export const C = class extends Option.getOrElse(a, () => Object) {};',
    'export const C = class extends (a ?? Object) {};',
    'autoGetOrElse',
  ),
  onPlain(
    '[OG-06] a getOrElse that is a decorator is parenthesised',
    '@Option.getOrElse(a, () => String)\nexport class D {}',
    '@(a ?? String)\nexport class D {}',
    'autoGetOrElse',
  ),
  onPlain(
    '[OG-07] a getOrElse with type arguments after it keeps them on the coalescing',
    'export const r = Option.getOrElse(a, () => Array)<string>;',
    'export const r = (a ?? Array)<string>;',
    'autoGetOrElse',
  ),
  onPlain(
    '[OG-08] an isSome with an optional call keeps the negation on the comparison',
    'export const r = !Option.isSome?.(a);',
    'export const r = !(a !== undefined);',
    'autoTest',
  ),
  rewrite(
    '[OG-09] a some with an optional call keeps the union of an arrow body in parentheses',
    'declare const v: string | undefined;\nexport const f = () => Option.some?.(v);',
    "declare const v: string | undefined;\nexport const f = () => ({ kind: 'some' as const, value: v });",
    'autoConstruct',
  ),
];

const inferCases: InvalidCase[] = [
  onInfer(
    '[OG-10] an infer type argument with a constraint keeps the constraint on its own name',
    'infer X extends string',
    '(infer X extends string)',
  ),
  onInfer(
    '[OG-11] a constrained infer at the end of a union keeps its constraint',
    'number | infer X extends string',
    '(number | infer X extends string)',
  ),
  onInfer(
    '[OG-12] a constrained infer at the end of an intersection keeps its constraint',
    '{} & infer X extends string',
    '({} & infer X extends string)',
  ),
  onInfer(
    '[OG-13] a constrained infer after keyof keeps its constraint',
    'keyof infer X extends string',
    '(keyof infer X extends string)',
  ),
  onInfer(
    '[OG-14] [regression] a constrained infer inside a type argument list needs no parentheses',
    'Array<infer X extends string>',
    'Array<infer X extends string>',
  ),
  onInfer(
    '[OG-15] [regression] a constrained infer in its own parentheses gets no second pair',
    'number | (infer X extends string)',
    'number | (infer X extends string)',
  ),
];

const declaredCases: InvalidCase[] = [
  rewrite(
    '[OG-16] some with an optional call follows its declared union type',
    "export const x: Option.Option<string | undefined> = Option.some?.('x');",
    `export const x: ${TAGGED_TYPE} = ${TAGGED_SOME};`,
    'autoType',
    'autoConstruct',
  ),
  rewrite(
    '[OG-17] some with an optional call as an arrow body follows the declared return type',
    "export const f = (): Option.Option<string | undefined> => Option.some?.('x');",
    `export const f = (): ${TAGGED_TYPE} => (${TAGGED_SOME});`,
    'autoType',
    'autoConstruct',
  ),
  rewrite(
    '[OG-18] [regression] an optional some with a plain declared type stays the value',
    "export const x: Option.Option<string> = Option.some?.('x');",
    "export const x: string | undefined = 'x';",
    'autoType',
    'autoConstruct',
  ),
];

const moduleCase = rewrite(
  '[OG-01] a user type of a module with effect in its name withholds no fix',
  `${LOOKALIKE}declare const a: Option.Option<string>;\nexport const r = m ? 1 : 2;`,
  `${LOOKALIKE}declare const a: string | undefined;\nexport const r = m ? 1 : 2;`,
  'autoType',
);

runRuleCases(
  'migrate-option',
  migrateOptionRule,
  { valid: [], invalid: [moduleCase, ...operandCases, ...inferCases, ...declaredCases] },
  { hosts: ['eslint'], typed: true },
);
