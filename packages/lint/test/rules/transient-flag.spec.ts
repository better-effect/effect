import { readFileSync } from 'node:fs';
import { expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { transientFlagRule } from '../../src/rules/transient-flag.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const CORE = "import { airlock, NamedError } from '@better-effect/core';";
const CORE_NS = "import * as core from '@better-effect/core';";
const undeclared = (name: string) => report('transientUndeclared', { name });
const at = (line: number, column: number, name: string) =>
  reportAt('transientUndeclared', line, column, { name });
const lock = (name: string, classify: string): string =>
  `export const ${name} = airlock({ classify: ${classify} });`;

const REPO_ROOT = new URL('../../../../', import.meta.url);
const REAL_LOCK_FILES: readonly (readonly [path: string, flags: number])[] = [
  ['packages/cli/src/airlocks/node.ts', 2],
  ['tools/scripts/airlocks/git.ts', 1],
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

const valid: ValidCase[] = [
  {
    name: '[TF-02] a returned class that declares a boolean transient field is not reported',
    code: lines(
      CORE,
      'class Safe extends Error { readonly transient = true; }',
      'class Fatal extends Error { readonly transient = false; }',
      'class Mutable extends Error { transient = false; }',
      'class Override extends Error { override readonly transient = true as const; }',
      'class Satisfies extends Error { readonly transient = false satisfies boolean; }',
      lock('lockSafe', '() => new Safe()'),
      lock('lockFatal', '() => new Fatal()'),
      lock('lockMutable', '() => new Mutable()'),
      lock('lockOverride', '() => new Override()'),
      lock('lockSatisfies', '() => new Satisfies()'),
    ),
  },
  {
    name: '[TF-08] a child that inherits a declared flag through skipped members is not reported',
    code: lines(
      CORE,
      'class Base extends Error { readonly transient = false; }',
      'class Child extends Base {}',
      'class Narrow extends Base { declare readonly transient: false; }',
      'abstract class Mid extends Base { abstract override readonly transient: boolean; }',
      'class Last extends Mid {}',
      lock('lockChild', '() => new Child()'),
      lock('lockNarrow', '() => new Narrow()'),
      lock('lockLast', '() => new Last()'),
    ),
  },
  {
    name: '[TF-09] an imported, member, mixin or ambient base is not reported',
    code: lines(
      CORE,
      "import { Foreign } from 'elsewhere';",
      'const errors = { Base: class Base extends Error {} };',
      'declare function mixin(base: typeof Error): typeof Error;',
      'class Mixed extends mixin(Error) {}',
      'declare class Ambient extends Error {}',
      'class FromImport extends Foreign {}',
      'class FromMember extends errors.Base {}',
      'class FromAmbient extends Ambient {}',
      lock('lockForeign', '() => new Foreign()'),
      lock('lockMember', '() => new errors.Base()'),
      lock('lockMixed', '() => new Mixed()'),
      lock('lockAmbient', '() => new Ambient()'),
      lock('lockFromImport', '() => new FromImport()'),
      lock('lockFromMember', '() => new FromMember()'),
      lock('lockFromAmbient', '() => new FromAmbient()'),
    ),
  },
  {
    name: '[TF-10] a NamedError class that declares the flag is not reported',
    code: lines(
      CORE,
      CORE_NS,
      "class Held extends NamedError('Held')<{}> { readonly transient = false; }",
      "class HeldNs extends core.NamedError('HeldNs')<{}> { readonly transient = false; }",
      lock('lockHeld', '() => new Held()'),
      lock('lockHeldNs', '() => new HeldNs()'),
    ),
  },
  {
    name: '[TF-11] imported, parameter, let, member, ambient, global, thrown, factory and non-literal options are not reported',
    code: lines(
      CORE,
      "import { Imported, classify as importedClassify } from 'elsewhere';",
      'declare const Ctor: typeof Error;',
      'declare const thrown: unknown;',
      'declare const options: { classify: () => Error };',
      'const errors = { NotFound: class NotFound extends Error {} };',
      'declare class Ambient extends Error {}',
      'let Moving = class Moving extends Error {};',
      'class NotFound extends Error { static from(value: unknown) { return new NotFound(); } }',
      'export function fromParam(Ctor: typeof Error) {',
      '  return airlock({ classify: () => new Ctor() });',
      '}',
      lock('lockImported', '() => new Imported()'),
      lock('lockLet', '() => new Moving()'),
      lock('lockMember', '() => new errors.NotFound()'),
      lock('lockAmbient', '() => new Ambient()'),
      lock('lockGlobal', "() => new Error('x')"),
      lock('lockThrown', '() => thrown'),
      lock('lockFactory', '() => NotFound.from(thrown)'),
      'export const lockImportedFn = airlock({ classify: importedClassify });',
      'export const lockSpreadOpts = airlock(options);',
    ),
  },
  {
    name: '[TF-12] an airlock from another module or a parameter named airlock is not reported',
    code: lines(
      "import { airlock as foreign } from 'elsewhere';",
      'class Hidden extends Error {}',
      'export const lockForeign = foreign({ classify: () => new Hidden() });',
      'export function wrap(airlock: typeof foreign) {',
      '  return airlock({ classify: () => new Hidden() });',
      '}',
    ),
  },
  {
    name: '[TF-13] a self-call, a self-const and classes that extend each other finish without a report',
    code: lines(
      CORE,
      'function loop(value: Error): Error { return loop(value); }',
      'const a = a;',
      'class Left extends Right {}',
      'class Right extends Left {}',
      lock('lockLoop', '() => loop(new Error())'),
      lock('lockSelf', '() => a'),
      lock('lockCycle', '() => new Left()'),
    ),
  },
  {
    name: '[TF-14] a parameter that shadows a flagless class name is not reported',
    code: lines(
      CORE,
      'class Shadowed extends Error {}',
      'export function wrap(Shadowed: typeof Error) {',
      '  return airlock({ classify: () => new Shadowed() });',
      '}',
    ),
  },
  {
    name: '[TF-18] a parameter that shadows NamedError or the core namespace is not reported',
    code: lines(
      "import { airlock, NamedError as Named } from '@better-effect/core';",
      CORE_NS,
      'export function withNamed(Named: typeof core.NamedError) {',
      "  class Held extends Named('Held') {}",
      "  const Lost = Named('Lost');",
      '  return airlock({ classify: () => new Held() || Lost });',
      '}',
      'export function withCore(core: { NamedError: typeof Named }) {',
      "  class HeldNs extends core.NamedError('HeldNs') {}",
      "  const LostNs = core.NamedError('LostNs');",
      '  return airlock({ classify: () => new HeldNs() || LostNs });',
      '}',
    ),
  },
  {
    name: '[TF-19] a later spread, non-literal key or classify getter leaves classify unknown',
    code: lines(
      CORE,
      'declare const overrides: object;',
      'declare const key: string;',
      'declare const other: () => Error;',
      'class Hidden extends Error {}',
      'export const lockSpread = airlock({ classify: () => new Hidden(), ...overrides });',
      'export const lockKey = airlock({ classify: () => new Hidden(), [key]: other });',
      'export const lockGetter = airlock({ classify: () => new Hidden(), get classify() { return other; } });',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[TF-01] a flagless Error subclass returned from classify is reported on the class name',
    code: lines(CORE, 'class NotFound extends Error {}', lock('lockTf01', '() => new NotFound()')),
    errors: [at(2, 7, 'NotFound')],
  },
  {
    name: '[TF-03] a typed, declare, non-literal, getter, static or constructor flag is reported',
    code: lines(
      CORE,
      'declare const shouldRepeat: boolean;',
      'class Typed extends Error { readonly transient: boolean; }',
      'class Declared extends Error { declare readonly transient: boolean; }',
      'class Bound extends Error { readonly transient = shouldRepeat; }',
      'class Getter extends Error { get transient() { return true; } }',
      'class StaticOnly extends Error { static readonly transient = true; }',
      'class Assigned extends Error { constructor() { super(); this.transient = true; } transient: boolean; }',
      lock('lockTyped', '() => new Typed()'),
      lock('lockDeclared', '() => new Declared()'),
      lock('lockBound', '() => new Bound()'),
      lock('lockGetter', '() => new Getter()'),
      lock('lockStatic', '() => new StaticOnly()'),
      lock('lockAssigned', '() => new Assigned()'),
    ),
    errors: [
      undeclared('Typed'),
      undeclared('Declared'),
      undeclared('Bound'),
      undeclared('Getter'),
      undeclared('StaticOnly'),
      undeclared('Assigned'),
    ],
  },
  {
    name: '[TF-04] every written classify form reports the flagless class it returns',
    code: lines(
      CORE,
      'class Arrow extends Error {}',
      'class Method extends Error {}',
      'class FnExpr extends Error {}',
      'class StrKey extends Error {}',
      'class FnDecl extends Error {}',
      'class Bound extends Error {}',
      'function classifyDecl() { return new FnDecl(); }',
      'const classify = () => new Bound();',
      'export const lockArrow = airlock({ classify: () => { return new Arrow(); } });',
      'export const lockMethod = airlock({ classify() { return new Method(); } });',
      'export const lockFnExpr = airlock({ classify: function () { return new FnExpr(); } });',
      "export const lockStrKey = airlock({ 'classify': () => new StrKey() });",
      'export const lockFnDecl = airlock({ classify: classifyDecl });',
      'export const lockBound = airlock({ classify });',
    ),
    errors: [
      undeclared('Arrow'),
      undeclared('Method'),
      undeclared('FnExpr'),
      undeclared('StrKey'),
      undeclared('FnDecl'),
      undeclared('Bound'),
    ],
  },
  {
    name: '[TF-05] every class that can be the returned value is reported and dropped values are not',
    code: lines(
      CORE,
      'declare const flag: boolean;',
      'class ThenCls extends Error {}',
      'class ElseCls extends Error {}',
      'class LeftNull extends Error {}',
      'class RightNull extends Error {}',
      'class LeftOr extends Error {}',
      'class RightOr extends Error {}',
      'class DroppedAnd extends Error {}',
      'class KeptAnd extends Error {}',
      'class FirstComma extends Error {}',
      'class LastComma extends Error {}',
      'class Wrapped extends Error {}',
      lock('lockCond', '() => (flag ? new ThenCls() : new ElseCls())'),
      lock('lockNullish', '() => new LeftNull() ?? new RightNull()'),
      lock('lockOr', '() => new LeftOr() || new RightOr()'),
      lock('lockAnd', '() => new DroppedAnd() && new KeptAnd()'),
      lock('lockComma', '() => (new FirstComma(), new LastComma())'),
      lock('lockWrap', '() => <Error>(new Wrapped() as Error)! satisfies Error'),
    ),
    errors: [
      undeclared('ThenCls'),
      undeclared('ElseCls'),
      undeclared('LeftNull'),
      undeclared('RightNull'),
      undeclared('LeftOr'),
      undeclared('RightOr'),
      undeclared('KeptAnd'),
      undeclared('LastComma'),
      undeclared('Wrapped'),
    ],
  },
  {
    name: '[TF-06] a const, a same-file call and a module instance each report their class',
    code: lines(
      CORE,
      'class A extends Error {}',
      'class B extends Error {}',
      'class C extends Error {}',
      'function makeB() { return new B(); }',
      'const heldC = new C();',
      'export const lockA = airlock({',
      '  classify: () => {',
      '    const held = new A();',
      '    return held;',
      '  },',
      '});',
      lock('lockB', '() => makeB()'),
      lock('lockC', '() => heldC'),
    ),
    errors: [undeclared('A'), undeclared('B'), undeclared('C')],
  },
  {
    name: '[TF-07] a nested function that is not returned is not reported',
    code: lines(
      CORE,
      'class Unused extends Error {}',
      'class Used extends Error {}',
      'export const lockNested = airlock({',
      '  classify: () => {',
      '    function inner() { return new Unused(); }',
      '    return new Used();',
      '  },',
      '});',
    ),
    errors: [undeclared('Used')],
  },
  {
    name: '[TF-08] a child of an undeclared same-file base is reported',
    code: lines(
      CORE,
      'class Plain extends Error {}',
      'class Leaf extends Plain {}',
      'class Hollow extends Plain { declare readonly transient: true; }',
      lock('lockLeaf', '() => new Leaf()'),
      lock('lockHollow', '() => new Hollow()'),
    ),
    errors: [undeclared('Leaf'), undeclared('Hollow')],
  },
  {
    name: '[TF-10] a NamedError class or const without a flag is reported, named or namespaced',
    code: lines(
      CORE,
      CORE_NS,
      "class Gone extends NamedError('Gone')<{}> {}",
      "const Lost = NamedError('Lost');",
      "class GoneNs extends core.NamedError('GoneNs')<{}> {}",
      "const LostNs = core.NamedError('LostNs');",
      lock('lockGone', '() => new Gone()'),
      lock('lockLost', '() => new Lost()'),
      lock('lockGoneNs', '() => new GoneNs()'),
      lock('lockLostNs', '() => new LostNs()'),
    ),
    errors: [undeclared('Gone'), undeclared('Lost'), undeclared('GoneNs'), undeclared('LostNs')],
  },
  {
    name: '[TF-12] a renamed or namespace airlock import still reports the returned class',
    code: lines(
      "import { airlock as wrap, NamedError } from '@better-effect/core';",
      CORE_NS,
      'class Renamed extends Error {}',
      'class Namespaced extends Error {}',
      'export const lockRenamed = wrap({ classify: () => new Renamed() });',
      'export const lockNs = core.airlock({ classify: () => new Namespaced() });',
    ),
    errors: [undeclared('Renamed'), undeclared('Namespaced')],
  },
  {
    name: '[TF-13] one class returned twice and by two airlocks is reported once',
    code: lines(
      CORE,
      'class Once extends Error {}',
      lock('lockFirst', '() => (new Once(), new Once())'),
      lock('lockSecond', '() => new Once()'),
    ),
    errors: [undeclared('Once')],
  },
  {
    name: '[TF-14] an inner flagless class that shadows a flagged module class is reported',
    code: lines(
      CORE,
      'class Outer extends Error { readonly transient = true; }',
      'export function wrap() {',
      '  class Outer extends Error {}',
      '  return airlock({ classify: () => new Outer() });',
      '}',
    ),
    errors: [undeclared('Outer')],
  },
  {
    name: '[TF-15] a merged class, overload, const class, inline class and retryOnError false are reported',
    code: lines(
      CORE,
      'class Merged extends Error {}',
      'interface Merged { extra: number; }',
      'function classifyOverload(value: number): Error;',
      'function classifyOverload() { return new Overload(); }',
      'class Overload extends Error {}',
      'const Kept = class extends Error {};',
      lock('lockMerged', '() => new Merged()'),
      'export const lockOverload = airlock({ classify: classifyOverload });',
      lock('lockKept', '() => new Kept()'),
      'export const lockInline = airlock({ classify: () => new (class extends Error {})() });',
      'class RetryOff extends Error {}',
      'export const lockRetry = airlock({ classify: () => new RetryOff(), retryOnError: false });',
    ),
    errors: [
      undeclared('Merged'),
      undeclared('Overload'),
      undeclared('Kept'),
      undeclared('this class'),
      undeclared('RetryOff'),
    ],
  },
  {
    name: '[TF-19] a classify that still wins after a spread or literal key reports the class',
    code: lines(
      CORE,
      'declare const overrides: object;',
      'declare const key: string;',
      'declare const other: () => Error;',
      'class Shown extends Error {}',
      'export const lockAfterSpread = airlock({ ...overrides, classify: () => new Shown() });',
      'export const lockAfterKey = airlock({ [key]: other, classify: () => new Shown() });',
      "export const lockLiteralKey = airlock({ classify: () => new Shown(), ['label']: other });",
    ),
    errors: [undeclared('Shown')],
  },
];

runRuleCases(
  'transient-flag',
  transientFlagRule,
  { valid: [...valid, ...realFiles], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
