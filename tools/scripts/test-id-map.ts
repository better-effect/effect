// The test-id map of DL-69: every test names the rule id it proves in its title, and the map is built from
// the spec sources on every run. A mention proves only when a test that is registered and runs stands
// behind it, judged from the syntax of one file.
import ts from 'typescript';
import {
  TITLE_CALLEES,
  SUITE_CALLEE,
  HARNESS_CALLEE,
  REGISTER_MODIFIERS,
  FOCUS_MODIFIER,
  RULE_ID_PATTERN,
  nodesOf,
  calleeOf,
  resolveLocal,
  namesOf,
  boundCallees,
  statementCalls,
  suiteCalls,
} from './test-id-syntax.ts';
import type { Callee, Names, Facts } from './test-id-syntax.ts';
import { discoverFocus, hasUnseenFocus } from './test-id-focus.ts';
import { harnessId, harnessProves } from './test-id-harness.ts';

export {
  TITLE_CALLEES,
  SUITE_CALLEE,
  RUNNER_MODULE,
  HARNESS_CALLEE,
  HARNESS_PATH,
  REGISTER_MODIFIERS,
  FOCUS_MODIFIER,
  RULE_ID_PATTERN,
} from './test-id-syntax.ts';
export { ACTIVE_HOSTS, UNTYPED_ONLY_HOST, CASE_KEYS } from './test-id-harness.ts';

/** One place where a spec file names a rule id, and whether a test that runs stands behind it. */
export interface TestIdMention {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly kind: 'title' | 'harness';
  readonly proves: boolean;
}

const BRACKETED = /\[([^\]\s]+)\]/g;

function isFunctionBody(node: ts.Expression | undefined, names: Names): boolean {
  if (node === undefined) return false;
  if (ts.isIdentifier(node) && names.functions.has(node.text)) return true;
  const body = resolveLocal(node, names);
  return ts.isArrowFunction(body) || ts.isFunctionExpression(body);
}

/** The callee of a call in a supported registration form: bound, with supported modifiers only. */
function supportedCallee(call: ts.CallExpression, facts: Facts): Callee | undefined {
  const callee = calleeOf(call);
  if (callee === undefined || !facts.bound.has(callee.root)) return undefined;
  const supported = callee.modifiers.every((modifier) => REGISTER_MODIFIERS.includes(modifier));
  return supported ? callee : undefined;
}

/** A suite runs a test when it is not skipped by focus and its own list registers one. */
function suiteRegisters(
  call: ts.CallExpression,
  focused: boolean,
  focusMode: boolean,
  facts: Facts,
): boolean {
  const below = facts.focusBelow.get(call) === true;
  if (focusMode && !focused && !below) return false;
  return registerAll(suiteCalls(call), focused ? below : focusMode, facts);
}

/** Whether this registration statement runs a test, in a list that does or does not run in focus mode. */
function registers(call: ts.CallExpression, focusMode: boolean, facts: Facts): boolean {
  const callee = supportedCallee(call, facts);
  if (callee === undefined) return false;
  if (callee.root === HARNESS_CALLEE) return !focusMode && harnessProves(call, facts);
  const focused = callee.modifiers.includes(FOCUS_MODIFIER);
  if (callee.root === SUITE_CALLEE) return suiteRegisters(call, focused, focusMode, facts);
  return (focused || !focusMode) && isFunctionBody(call.arguments[1], facts);
}

/** Records every proving call of one registration context; true when there is at least one. */
function registerAll(
  calls: readonly ts.CallExpression[],
  focusMode: boolean,
  facts: Facts,
): boolean {
  const proved = calls.filter((call) => registers(call, focusMode, facts));
  for (const call of proved) facts.proving.add(call);
  return proved.length > 0;
}

function provingCalls(
  sourceFile: ts.SourceFile,
  file: string,
  nodes: readonly ts.Node[],
): ReadonlySet<ts.CallExpression> {
  const facts: Facts = {
    ...namesOf(sourceFile, nodes),
    bound: boundCallees(sourceFile, file, nodes),
    focusBelow: new Map(),
    focused: new Set(),
    proving: new Set(),
  };
  const top = statementCalls(sourceFile.statements);
  const focusMode = discoverFocus(top, facts);
  if (hasUnseenFocus(nodes, facts)) return new Set();
  registerAll(top, focusMode, facts);
  return facts.proving;
}

/** The text of a title argument; the parts around an interpolation never join into one bracket. */
function titleText(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return '';
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('\n');
}

function titleIds(node: ts.Expression): readonly string[] {
  return Array.from(titleText(node).matchAll(BRACKETED), (match) => String(match[1])).filter((id) =>
    RULE_ID_PATTERN.test(id),
  );
}

/** The rule ids one call names, as a title or as a harness label. */
function namedBy(
  call: ts.CallExpression,
): { readonly kind: TestIdMention['kind']; readonly ids: readonly string[] } | undefined {
  const root = calleeOf(call)?.root;
  if (root === HARNESS_CALLEE) {
    const id = harnessId(call);
    return { kind: 'harness', ids: id === undefined ? [] : [id] };
  }
  const title = call.arguments[0];
  if (root === undefined || title === undefined || !TITLE_CALLEES.includes(root)) return undefined;
  return { kind: 'title', ids: titleIds(title) };
}

/** The rule-id mentions of one spec file; `file` is its repository-relative POSIX path. */
export function scanTestIds(source: string, file: string): readonly TestIdMention[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const nodes = nodesOf(sourceFile);
  const proving = provingCalls(sourceFile, file, nodes);
  return nodes.filter(ts.isCallExpression).flatMap((call) => {
    const named = namedBy(call);
    const first = call.arguments[0];
    if (named === undefined || first === undefined) return [];
    const line = sourceFile.getLineAndCharacterOfPosition(first.getStart(sourceFile)).line + 1;
    const proves = proving.has(call);
    return named.ids.map((id) => ({ id, file, line, kind: named.kind, proves }));
  });
}
