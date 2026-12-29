import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';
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
  REGISTER_MODIFIERS,
  FOCUS_MODIFIER,
  RULE_ID_PATTERN,
} from './test-id-syntax.ts';
export { ACTIVE_HOSTS, UNTYPED_ONLY_HOST, CASE_KEYS } from './test-id-harness.ts';

export interface TestIdMention {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly kind: 'title' | 'harness';
  readonly proves: boolean;
}

export const DUPLICATE_TEST_ID = 'be/duplicate-test-id';

export interface TestCase {
  readonly id: string;
  readonly title: string;
  readonly file: string;
  readonly line: number;
}

export interface SpecChange {
  readonly before: readonly TestCase[];
  readonly after: readonly TestCase[];
  readonly others: readonly TestCase[];
}

export interface DuplicateTestId {
  readonly added: TestCase;
  readonly other: TestCase;
}

const CASE_CALLEES: readonly string[] = Object.freeze(['it', 'test']);
const LEADING_TAGS: Readonly<RegExp> = Object.freeze(/^\s*((?:\[[^\]\s]+\]\s*)+)/u);
const CASE_ID: Readonly<RegExp> = Object.freeze(/^[A-Z][\w:-]*\d[\w:-]*$/u);
const DECISION_ID: Readonly<RegExp> = Object.freeze(/^DL-\d+$/u);
const NUMBERED_ID: Readonly<RegExp> = Object.freeze(/^([A-Z][A-Z0-9]*)-\d/u);
const LEDGER_PREFIXES: readonly string[] = Object.freeze(['B', 'DL']);

function isFunctionBody(node: ts.Expression | undefined, names: Names): boolean {
  if (node === undefined) return false;
  if (ts.isIdentifier(node) && names.functions.has(node.text)) return true;
  const body = resolveLocal(node, names);
  return ts.isArrowFunction(body) || ts.isFunctionExpression(body);
}

function supportedCallee(call: ts.CallExpression, facts: Facts): Callee | undefined {
  const callee = calleeOf(call);
  if (callee === undefined || !facts.bound.has(callee.root)) return undefined;
  const supported = callee.modifiers.every((modifier) => REGISTER_MODIFIERS.includes(modifier));
  return supported ? callee : undefined;
}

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

function registers(call: ts.CallExpression, focusMode: boolean, facts: Facts): boolean {
  const callee = supportedCallee(call, facts);
  if (callee === undefined) return false;
  if (callee.root === HARNESS_CALLEE) return !focusMode && harnessProves(call, facts);
  const focused = callee.modifiers.includes(FOCUS_MODIFIER);
  if (callee.root === SUITE_CALLEE) return suiteRegisters(call, focused, focusMode, facts);
  return (focused || !focusMode) && isFunctionBody(call.arguments[1], facts);
}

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
  harness: string,
): ReadonlySet<ts.CallExpression> {
  const facts: Facts = {
    ...namesOf(sourceFile, nodes),
    bound: boundCallees(sourceFile, file, nodes, harness),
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

function titleText(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return '';
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('\n');
}

function titleIds(node: ts.Expression): readonly string[] {
  const bracketed = /\[([^\]\s]+)\]/g;
  return Array.from(titleText(node).matchAll(bracketed), (match) => String(match[1])).filter((id) =>
    RULE_ID_PATTERN.test(id),
  );
}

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

export function scanTestIds(
  source: string,
  file: string,
  harness: string,
): readonly TestIdMention[] {
  const sourceFile = parseSource(file, source);
  const nodes = nodesOf(sourceFile);
  const proving = provingCalls(sourceFile, file, nodes, harness);
  return nodes.filter(ts.isCallExpression).flatMap((call) => {
    const named = namedBy(call);
    const first = call.arguments[0];
    if (named === undefined || first === undefined) return [];
    const line = sourceFile.getLineAndCharacterOfPosition(first.getStart(sourceFile)).line + 1;
    const proves = proving.has(call);
    return named.ids.map((id) => ({ id, file, line, kind: named.kind, proves }));
  });
}

function calleeRoot(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) {
    return calleeRoot(node.expression);
  }
  return ts.isTaggedTemplateExpression(node) ? calleeRoot(node.tag) : undefined;
}

function literalTitle(node: ts.Expression | undefined): string {
  if (node === undefined) return '';
  if (ts.isStringLiteralLike(node)) return node.text;
  return ts.isTemplateExpression(node) ? node.head.text : '';
}

export function caseIdOf(title: string): string | undefined {
  const leading = LEADING_TAGS.exec(title)?.[1] ?? '';
  const ids = Array.from(leading.matchAll(/\[([^\]]+)\]/gu), (match) => match[1] ?? '').filter(
    (id) => CASE_ID.test(id),
  );
  return ids.find((id) => !DECISION_ID.test(id)) ?? ids[0];
}

export function testCasesOf(text: string, file: string): readonly TestCase[] {
  const source = parseSource(file, text);
  return nodesOf(source)
    .filter(ts.isCallExpression)
    .flatMap((call) => {
      const [first] = call.arguments;
      const title = literalTitle(first);
      const id = caseIdOf(title);
      if (id === undefined || !CASE_CALLEES.includes(calleeRoot(call.expression) ?? '')) return [];
      const start = first?.getStart(source) ?? 0;
      return [{ id, title, file, line: source.getLineAndCharacterOfPosition(start).line + 1 }];
    });
}

function countById(cases: readonly TestCase[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { id } of cases) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

export function addedIds(
  before: readonly TestCase[],
  after: readonly TestCase[],
): ReadonlySet<string> {
  const old = countById(before);
  const added = [...countById(after)].filter(([id, count]) => count > (old.get(id) ?? 0));
  return new Set(added.map(([id]) => id));
}

export function duplicateTestIds(change: SpecChange): readonly DuplicateTestId[] {
  const { before, after, others } = change;
  return [...addedIds(before, after)].flatMap((id) => {
    const mine = after.filter((entry) => entry.id === id);
    const known = new Set(before.filter((entry) => entry.id === id).map(({ title }) => title));
    const fresh = mine.filter(({ title }) => !known.has(title));
    const added = fresh.at(-1) ?? mine.at(-1);
    const other = [...others.filter((entry) => entry.id === id), ...mine].find(
      (entry) => entry !== added,
    );
    return added === undefined || other === undefined ? [] : [{ added, other }];
  });
}

export function formatDuplicate({ added, other }: DuplicateTestId): string {
  const prefix = NUMBERED_ID.exec(added.id)?.[1] ?? '';
  const step =
    prefix === '' || LEDGER_PREFIXES.includes(prefix)
      ? 'One case keeps the id. Give this case a prefix id of its own and name the row in its title'
      : `Give this case [${prefix}-<issue>-<n>] with the number of your issue, or take a prefix that no spec uses`;
  return `${added.file}:${String(added.line)} ${DUPLICATE_TEST_ID} [${added.id}] also names the case at ${other.file}:${String(other.line)}. ${step}`;
}
