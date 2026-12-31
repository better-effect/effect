import { noManualCauseRule } from '../../src/rules/no-manual-cause.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';

const CORE = "import { ok } from '@better-effect/core';";
const ADDED = "import { ok, causeOf } from '@better-effect/core';";
const LINE = "import { causeOf } from '@better-effect/core';";
const ALIAS = "import { causeOf as read } from '@better-effect/core';";
const PAIR = "r.kind === 'defect' ? r.defect : r.reason";
const CHAIN = `r.kind === 'failure' ? r.error : ${PAIR}`;
const BOTH = "{ kind: 'defect'; defect: unknown } | { kind: 'aborted'; reason: unknown }";
const ALL = `${BOTH} | { kind: 'failure'; error: unknown }`;
const RESULT = 'causeOf(r)';
const CASES = "case 'defect': return r.defect; case 'aborted': return r.reason;";
const THIRD = "case 'failure': return r.error;";
const NEVER = 'default: return r satisfies never;';
const TWO = `switch (r.kind) { ${CASES} ${NEVER} }`;
const THREE = `switch (r.kind) { ${THIRD} ${CASES} ${NEVER} }`;
const RETURN = 'return causeOf(r);';

function body(statement: string, type = BOTH): string {
  return `function getCause(r: ${type}): unknown { ${statement} }`;
}

function value(expression: string): string {
  return body(`return ${expression};`);
}

function accepted(name: string, code: string): ValidCase {
  return { name, code };
}

function manual(result = 'r'): InvalidCase['errors'][number] {
  return report('manualCause', { result });
}

function reported(
  name: string,
  code: string,
  output: string | null = null,
  result = 'r',
): InvalidCase {
  return { name, code, output, errors: [manual(result)] };
}

function imported(name: string, before: string, after: string, call = RESULT): InvalidCase {
  return reported(name, `${before}\n${value(PAIR)}`, `${after}\n${value(call)}`);
}

function converted(name: string, statement: string, result: string): InvalidCase {
  return reported(name, `${LINE}${body(statement)}`, `${LINE}${body(result)}`);
}

function parenthesized(expression: string): string {
  return `return (\n${expression}\n);`;
}

function startingAt(name: string, code: string, line: number, result = 'r'): InvalidCase {
  return { name, code, output: null, errors: [reportAt('manualCause', line, 1, { result })] };
}

function helper(name: string): string {
  return `function ${name}(r: ${ALL}): unknown { ${THREE} }`;
}

const valid: readonly ValidCase[] = [
  accepted('[NMC-01] mixed calls', value("r.kind === 'defect' ? f(r.defect) : g(r.reason)")),
  accepted('[NMC-02] one payload', value("r.kind === 'defect' ? r.defect : undefined")),
  accepted(
    '[NMC-03] exit codes',
    body(`switch (r.kind) { case 'defect': return 2; case 'aborted': return 3; ${NEVER} }`),
  ),
  accepted('[NMC-04] helper definition', `export ${helper('causeOf')}`),
  accepted(
    '[NMC-75] a function after the exported helper',
    `export ${helper('causeOf')}\n${helper('other')}`,
  ),
  accepted(
    '[NMC-76] a function before the unexported helper',
    `${helper('other')}\n${helper('causeOf')}`,
  ),
  accepted(
    '[NMC-77] one kind with the exhaustive default',
    body(
      `switch (r.kind) { case 'defect': return r.defect; ${NEVER} }`,
      "{ kind: 'defect'; defect: unknown }",
    ),
  ),
  accepted(
    '[NMC-78] type arguments on both calls',
    value("r.kind === 'defect' ? f<T>(r.defect) : f<T>(r.reason)"),
  ),
  accepted(
    '[NMC-79] optional call on both branches',
    value("r.kind === 'defect' ? f?.(r.defect) : f?.(r.reason)"),
  ),
  accepted('[NMC-05] distinct results', value("r.kind === 'defect' ? r.defect : s.reason")),
  accepted(
    '[NMC-09] missing default belongs to the switch rule',
    body(`switch (r.kind) { ${CASES} }`),
  ),
  accepted(
    '[NMC-12] default does other work',
    body(`switch (r.kind) { ${CASES} default: return 0; }`),
  ),
  accepted(
    '[NMC-13] only two cases agree',
    body(
      `switch (r.kind) { case 'failure': return r.error; case 'defect': return panic(r.defect); case 'aborted': return panic(r.reason); ${NEVER} }`,
    ),
  ),
  accepted(
    '[NMC-24] success case returns a value',
    body(`switch (r.kind) { case 'ok': return r.value; ${THIRD} ${CASES} ${NEVER} }`),
  ),
  accepted('[NMC-35] computed member', value("r['kind'] === 'defect' ? r.defect : r.reason")),
  accepted('[NMC-36] optional member', value("r?.kind === 'defect' ? r.defect : r.reason")),
  accepted(
    '[NMC-37] assertions on operands',
    value("(r as R).kind === 'defect' ? r!.defect : (r satisfies R).reason"),
  ),
  accepted('[NMC-38] data and comments', `const sample = "${PAIR}"; /* ${CHAIN} */`),
  accepted('[NMC-39] duplicate payload', value("r.kind === 'defect' ? r.defect : r.defect")),
  accepted(
    '[NMC-40] extra statement in a block',
    body(
      `switch (r.kind) { case 'defect': { work(); return r.defect; } case 'aborted': return r.reason; ${NEVER} }`,
    ),
  ),
  accepted(
    '[NMC-41] optional and generic calls',
    value("r.kind === 'defect' ? f?.(r.defect) : f<T>(r.reason)"),
  ),
  accepted('[NMC-42] no cases', body('switch (r.kind) {}')),
  accepted(
    '[NMC-43] type positions and exports',
    "type T = typeof r; interface X extends T {} class C implements X {} export type Y = X['kind'];",
  ),
  accepted(
    '[NMC-44] read as a value and exported',
    'const v = r.defect; send(v); export { v }; let x; x = typeof v; void v; new v();',
  ),
  accepted('[NMC-45] empty source', ''),
  accepted('[NMC-46] missing key', value("r.kind === '' ? r.defect : r.reason")),
  accepted('[NMC-47] wrong kind', value('r.kind === 1 ? r.defect : r.reason')),
  accepted(
    '[NMC-48] wrong default subject',
    body(`switch (r.kind) { ${CASES} default: return s satisfies never; }`),
  ),
];

const NS = "import * as core from '@better-effect/core';";
const SIDE = "import '@better-effect/core';";
const DEFAULT = "import core from '@better-effect/core';";
const TYPES = "import type { Result } from '@better-effect/kernel';";
const LOCAL = 'const causeOf = 0;';
const CONFLICT = "import { ok, causeOf as causeOfOp } from '@better-effect/core';";
const BLOCKS = `switch (r.kind) { case 'defect': { return r.defect; } case 'aborted': { return r.reason; } ${NEVER} }`;
const REPEATED = `const a: unknown = ${PAIR}, b: unknown = ${PAIR};`;
const MEMBER = "state.result.kind === 'defect' ? state.result.defect : state.result.reason";
const WRAPPED = "r.kind === 'defect' ? f(r.defect) : f(r.reason)";
const TYPED = "import type { causeOf } from '@better-effect/core';";
const RENAMED = "import type { causeOf as read } from '@better-effect/core';";
const COMMENT = "import { ok, /* keep */ err } from '@better-effect/core';";
const KIT = "import { ok } from '@better-effect/kit/core';";

const TYPED_SWITCH = "if (r.kind === 'ok') return r.value; ";
const NAMED = "import type { Result as Answer } from '@better-effect/kernel';";
const EXPLICIT = 'Answer<string, Error>';
const EXTRA = "import { causeOf } from '@better-effect/kernel';";

const HIDDEN = `${ALIAS}function outer(read: Function) { ${value(PAIR)} }`;
const NO_SEMI = SIDE.slice(0, -1);
const PARTIAL = `${HIDDEN}${value('read(r)')}`;
const FOREIGN = "import type { Result } from 'other';";
const SHADOW = 'type Result<A, E> = Foreign<A, E>;';
const UNSAFE_SWITCH = body(`${TYPED_SWITCH}${THREE}`, 'Result<string, Error>');
const REASON = "{ kind: 'aborted'; reason: unknown }";
const TAIL = "=== 'defect' ? r.defect : r.reason";

const invalid: readonly InvalidCase[] = [
  imported('[NMC-06] two arms', CORE, ADDED),
  startingAt(
    '[NMC-07] wrapped chain',
    `${CORE}${body(parenthesized(`r.kind === 'failure' ? f(r.error) : ${WRAPPED}`), ALL)}`,
    2,
  ),
  reported(
    '[NMC-08] exhaustive switch',
    `${CORE}${body(THREE, ALL)}`,
    `${ADDED}${body(RETURN, ALL)}`,
  ),
  reported('[NMC-10] no eligible import', value(PAIR)),
  reported(
    '[NMC-11] comment separates tokens',
    `${CORE}${value("r.kind === 'defect' ? r.defect :/*keep*/r.reason")}`,
  ),
  reported('[NMC-14] two cases', `${CORE}${body(TWO)}`, `${ADDED}${body(RETURN)}`),
  imported(
    '[NMC-15] type declaration',
    TYPES,
    `${TYPES}\nimport { causeOf } from '@better-effect/kernel';`,
  ),
  imported('[NMC-16] visible alias', ALIAS, ALIAS, 'read(r)'),
  imported('[NMC-17] occupied binding', `${CORE}${LOCAL}`, `${CONFLICT}${LOCAL}`, 'causeOfOp(r)'),
  startingAt(
    '[NMC-18] inner match after success',
    `${CORE}${body(parenthesized(`r.kind === 'ok' ? r.value :\n${PAIR}`))}`,
    3,
  ),
  reported(
    '[NMC-19] changing getter',
    `${CORE}let n = 0; const state = { get result() { return { kind: 'defect', defect: ++n }; } };${value(MEMBER)}`,
    null,
    'state.result',
  ),
  reported('[NMC-20] blocks', `${CORE}${body(BLOCKS)}`, `${ADDED}${body(RETURN)}`),
  imported('[NMC-21] namespace', NS, `${NS}\n${LINE}`),
  imported('[NMC-22] side effect', SIDE, `${SIDE}\n${LINE}`),
  imported('[NMC-23] default only', DEFAULT, `${DEFAULT}\n${LINE}`),
  reported('[NMC-25] hidden value alias', HIDDEN),
  imported(
    '[NMC-26] type binding',
    TYPED,
    `${TYPED}\nimport { causeOf as causeOfOp } from '@better-effect/core';`,
    'causeOfOp(r)',
  ),
  imported(
    '[NMC-27] inline type binding',
    "import { type causeOf, ok } from '@better-effect/core';",
    "import { type causeOf, ok, causeOf as causeOfOp } from '@better-effect/core';",
    'causeOfOp(r)',
  ),
  imported('[NMC-28] renamed type never called', RENAMED, `${RENAMED}\n${LINE}`),
  imported(
    '[NMC-29] import comment survives',
    COMMENT,
    "import { ok, /* keep */ err, causeOf } from '@better-effect/core';",
  ),
  {
    name: '[NMC-30] two sites share one binding',
    code: `${CORE}${body(REPEATED)}`,
    output: `${ADDED}${body('const a: unknown = causeOf(r), b: unknown = causeOf(r);')}`,
    errors: [manual(), manual()],
  },
  reported(
    '[NMC-31] throwing second access',
    `${CORE}let n = 0; const state = { get result() { if (n++) throw Error(); return { kind: 'defect', defect: 1 }; } };${value(MEMBER)}`,
    null,
    'state.result',
  ),
  startingAt('[NMC-32] repeated discriminant', `${CORE}${body(parenthesized(CHAIN), ALL)}`, 2),
  reported(
    '[NMC-33] overloaded wrapper',
    `${CORE}declare function f(x: number): number; declare function f(x: string): string;${body(`return ${WRAPPED};`, "{ kind: 'defect'; defect: number } | { kind: 'aborted'; reason: string }")}`,
  ),
  imported('[NMC-34] kit subpath', KIT, "import { ok, causeOf } from '@better-effect/kit/core';"),
  imported(
    '[NMC-49] other module',
    `import { causeOf } from 'other';${CORE}`,
    `import { causeOf } from 'other';${CONFLICT}`,
    'causeOfOp(r)',
  ),
  reported(
    '[NMC-50] var hides the import',
    `${ALIAS}${body(`if (x) { var read; } return ${PAIR};`)}`,
  ),
  reported('[NMC-51] enum hides the import', `${ALIAS}${body(`enum read { A } return ${PAIR};`)}`),
  reported(
    '[NMC-52] namespace hides the import',
    `${ALIAS}namespace N { export namespace read { export const a = 1; } ${value(PAIR)} }`,
  ),
  reported(
    '[NMC-53] parentheses',
    `${CORE}${value("(r).kind === 'defect' ? (r.defect) : (r.reason)")}`,
    `${ADDED}${value(RESULT)}`,
  ),
  reported('[NMC-54] nested use of a result', `${CORE}${value(`log(${PAIR})`)}`),
  reported('[NMC-55] nested local const', `${ALIAS}${body(`const read = f; return ${PAIR};`)}`),
  imported('[NMC-56] direct existing import', LINE, LINE),
  reported(
    '[NMC-57] qualified wrapper',
    `${CORE}${value("r.kind === 'defect' ? ns.f(r.defect) : ns.f(r.reason)")}`,
  ),
  reported(
    '[NMC-58] already partly converted',
    `${LINE}${value(RESULT)}${body(`return ${CHAIN};`, ALL).replace('getCause', 'other')}`,
  ),
  reported(
    '[NMC-59] outer and inner conflicts',
    `${CORE}${LOCAL}${body(`const causeOfOp = 0; return ${PAIR};`)}`,
    `import { ok, causeOf as causeOfOp2 } from '@better-effect/core';${LOCAL}${body('const causeOfOp = 0; return causeOfOp2(r);')}`,
  ),
  reported(
    '[NMC-60] following parenthesis',
    `${NO_SEMI}\r\n${value(PAIR)}\r\n(f)()`,
    `${NO_SEMI}\r\n${LINE}\r\n${value(RESULT)}\r\n(f)()`,
  ),
  reported(
    '[NMC-61] following array',
    `${NO_SEMI}\n${value(PAIR)}\n[x]`,
    `${NO_SEMI}\n${LINE}\n${value(RESULT)}\n[x]`,
  ),
  reported(
    '[NMC-62] following template',
    `${NO_SEMI}\n${value(PAIR)}\n\`x\``,
    `${NO_SEMI}\n${LINE}\n${value(RESULT)}\n\`x\``,
  ),
  reported(
    '[NMC-63] nested object import from another source',
    `import { promises } from 'node:fs';${value(PAIR)}`,
  ),
  reported('[NMC-64] narrowing context', `${CORE}${body(`const c: string = ${PAIR};`)}`),
  reported(
    '[NMC-65] nested branch inside a different conditional',
    `${CORE}${value(`active ? (${PAIR}) : 0`)}`,
  ),
  reported(
    '[NMC-66] switch with same wrapper',
    `${CORE}${body(`switch (r.kind) { case 'defect': return f(r.defect); case 'aborted': return f(r.reason); ${NEVER} }`)}`,
  ),
  reported(
    '[NMC-67] narrowed imported Result',
    `${NAMED}\n${body(`${TYPED_SWITCH}${THREE}`, EXPLICIT)}`,
    `${NAMED}\n${EXTRA}\n${body(`${TYPED_SWITCH}${RETURN}`, EXPLICIT)}`,
  ),
  reported('[NMC-68] unproven type alias', `${CORE}${body(THREE, 'LocalResult')}`),
  reported('[NMC-69] reassigned subject', `${CORE}${body(`r = next(); return ${PAIR};`)}`),
  {
    name: '[NMC-70] only the visible alias is called',
    code: `${HIDDEN}${value(PAIR)}`,
    output: PARTIAL,
    errors: [manual(), manual()],
    followUp: true,
  },
  reported(
    '[NMC-71] empty named import',
    `import {} from '@better-effect/core';\n${value(PAIR)}`,
    `import {} from '@better-effect/core';\n${LINE}\n${value(RESULT)}`,
  ),
  reported(
    '[NMC-72] inline renamed type',
    `import { type causeOf as read, ok } from '@better-effect/core';\n${value(PAIR)}`,
    `import { type causeOf as read, ok, causeOf } from '@better-effect/core';\n${value(RESULT)}`,
  ),
  reported(
    '[NMC-73] unresolved name already used',
    `${CORE}use(causeOf);${value(PAIR)}`,
    `${CONFLICT}use(causeOf);${value('causeOfOp(r)')}`,
  ),
  startingAt(
    '[NMC-74] plain three-way chain with changing kind',
    `${CORE}let n = 0; const x = { get kind() { return n++ ? 'aborted' : 'defect'; }, defect: 1, reason: 2, error: 3 };const cause = (\n${CHAIN.replaceAll('r.', 'x.')}\n);`,
    2,
    'x',
  ),
  reported(
    '[NMC-80] optional payload',
    `${CORE}${body(`return ${PAIR};`, `{ kind: 'defect'; defect?: unknown } | ${REASON}`)}`,
  ),
  reported(
    '[NMC-81] optional tag',
    `${CORE}${body(`return ${PAIR};`, `{ kind?: 'defect'; defect: unknown } | ${REASON}`)}`,
  ),
  reported(
    '[NMC-82] index signature in place of a payload',
    `${CORE}${body(`return ${PAIR};`, `{ kind: 'defect'; [key: string]: unknown } | ${REASON}`)}`,
  ),
  reported('[NMC-83] third variant for a two-way read', `${CORE}${body(`return ${PAIR};`, ALL)}`),
  reported('[NMC-84] Result of another package', `${FOREIGN}\n${CORE}${UNSAFE_SWITCH}`),
  reported(
    '[NMC-85] local type hides the imported Result',
    `${TYPES}\n${CORE}function outer() { ${SHADOW} ${UNSAFE_SWITCH} }`,
  ),
  reported(
    '[NMC-86] read in a nested function named causeOf',
    `function outer() { ${helper('causeOf')} }`,
  ),
  reported('[NMC-87] hidden site after the alias was called', PARTIAL),
  reported(
    '[NMC-88] subject right after return',
    `${CORE}${body(`return(r).kind ${TAIL};`)}`,
    `${ADDED}${body(RETURN)}`,
  ),
  converted('[NMC-89] double parentheses', `return((r)).kind ${TAIL};`, RETURN),
  reported(
    '[NMC-90] comparison right after return',
    `${ALIAS}${body("return(r.kind === 'defect') ? r.defect : r.reason;")}`,
    `${ALIAS}${body('return read(r);')}`,
  ),
  converted('[NMC-91] grouped conditional', `return(${PAIR});`, 'return(causeOf(r));'),
  converted('[NMC-92] comment', `return/*keep*/(r).kind ${TAIL};`, 'return/*keep*/causeOf(r);'),
  {
    name: '[NMC-93] initializer and return share one import',
    code: `${CORE}${body(`const c: unknown=(r).kind ${TAIL}; return(r).kind ${TAIL};`)}`,
    output: `${ADDED}${body('const c: unknown=causeOf(r); return causeOf(r);')}`,
    errors: [manual(), manual()],
  },
];

runRuleCases(
  'no-manual-cause',
  noManualCauseRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
