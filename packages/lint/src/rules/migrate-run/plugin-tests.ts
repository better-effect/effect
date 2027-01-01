import type { Context, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  childNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { childOf, declaredVariablesAt } from '../../kit/node-guards.ts';
import { FUNCTIONS, rewriteOf, sliceOf, textOf } from './plugin-test-rewrite.ts';
import type { Rewrite, TestCall } from './plugin-test-rewrite.ts';

const PLUGIN = '@effect/vitest';
const RUNNER = 'vitest';
const TEST_NAME = 'it';

const PLUGIN_ONLY_NAMES: ReadonlySet<string> = new Set([
  'API',
  'Vitest',
  'addEqualityTesters',
  'describeWrapped',
  'effect',
  'flakyTest',
  'layer',
  'live',
  'makeMethods',
  'prop',
  'scoped',
  'scopedLive',
]);
const HOOKS: ReadonlySet<string> = new Set(['afterAll', 'afterEach', 'beforeAll', 'beforeEach']);
const TEST_MEMBERS: ReadonlySet<string> = new Set(['effect', 'live']);
const RUNNER_MEMBERS: ReadonlySet<string> = new Set([
  'concurrent',
  'each',
  'extend',
  'fails',
  'for',
  'only',
  'runIf',
  'sequential',
  'skip',
  'skipIf',
  'todo',
]);

interface Modifier {
  readonly written: string;
  readonly called: boolean;
}

const MODIFIERS: ReadonlyMap<string, Modifier> = new Map([
  ['skip', { written: 'skip', called: false }],
  ['only', { written: 'only', called: false }],
  ['fails', { written: 'fails', called: false }],
  ['skipIf', { written: 'skipIf', called: true }],
  ['runIf', { written: 'runIf', called: true }],
  ['each', { written: 'for', called: true }],
]);

interface Finding {
  readonly node: NodeRecord;
  readonly form?: string;
  readonly rewrite?: Rewrite;
}

function memberName(member: NodeRecord): string | undefined {
  return member['computed'] === true
    ? stringTextOf(member['property'])
    : identifierName(member['property']);
}

function isCallOf(call: NodeRecord | undefined, callee: NodeRecord): call is NodeRecord {
  return call?.['type'] === 'CallExpression' && call['callee'] === callee;
}

function isMemberOf(member: NodeRecord | undefined, object: NodeRecord): member is NodeRecord {
  return member?.['type'] === 'MemberExpression' && member['object'] === object;
}

function modifierApplication(
  sourceCode: SourceCode,
  current: NodeRecord,
  modifier: Modifier,
  form: string,
):
  | {
      readonly current: NodeRecord;
      readonly suffix: string;
      readonly kept: readonly [number, number][];
    }
  | Finding {
  const suffix = `.${modifier.written}`;
  if (!modifier.called) return { current, suffix, kept: [] };
  if (sourceCode.getTokenAfter(asNode(current))?.value === ')') return { node: current, form };
  const applied = parentOf(current);
  if (!isCallOf(applied, current)) return { node: current, form };
  const range: [number, number] = [rangeOf(current)[1], rangeOf(applied)[1]];
  return { current: applied, suffix: suffix + sliceOf(sourceCode, ...range), kept: [range] };
}

function testCallOf(sourceCode: SourceCode, base: string, member: NodeRecord): TestCall | Finding {
  let current = member;
  let suffix = '';
  let each = false;
  const kept: (readonly [number, number])[] = [];
  let parent = parentOf(current);
  while (isMemberOf(parent, current)) {
    const name = memberName(parent);
    const modifier = name === undefined ? undefined : MODIFIERS.get(name);
    const form = name === undefined ? base : `${base}.${name}`;
    if (modifier === undefined) return { node: parent, form };
    each ||= name === 'each';
    const application = modifierApplication(sourceCode, parent, modifier, form);
    if ('node' in application) return application;
    suffix += application.suffix;
    kept.push(...application.kept);
    current = application.current;
    parent = parentOf(current);
  }
  const form = each ? `${base}.each` : base;
  if (!isCallOf(parent, current)) return { node: current, form };
  return { call: parent, form, live: base === `${TEST_NAME}.live`, each, suffix, kept };
}

function testUse(sourceCode: SourceCode, use: NodeRecord): Finding | undefined {
  const parent = parentOf(use);
  if (isCallOf(parent, use)) return undefined;
  if (!isMemberOf(parent, use)) return { node: use, form: TEST_NAME };
  const name = memberName(parent);
  if (name === undefined) return { node: parent, form: TEST_NAME };
  if (RUNNER_MEMBERS.has(name)) return undefined;
  const base = `${TEST_NAME}.${name}`;
  if (!TEST_MEMBERS.has(name)) return { node: parent, form: base };
  const test = testCallOf(sourceCode, base, parent);
  if (!('call' in test)) return test;
  const rewrite = rewriteOf(sourceCode, test, textOf(sourceCode, use));
  return rewrite === undefined
    ? { node: test.call, form: test.form }
    : { node: test.call, rewrite };
}

function returnsValue(node: NodeRecord): boolean {
  if (FUNCTIONS.has(String(node['type']))) return false;
  if (node['type'] === 'ReturnStatement') return isRecord(node['argument']);
  return childNodes(node).some(returnsValue);
}

function givesNothingBack(fn: NodeRecord): boolean {
  const body = childOf(fn, 'body');
  if (body?.['type'] !== 'BlockStatement') return false;
  return childNodes(body).every((statement) => !returnsValue(statement));
}

function hookUse(hook: string, use: NodeRecord): Finding | undefined {
  const call = parentOf(use);
  if (!isCallOf(call, use)) return undefined;
  const [fn] = nodesOf(call['arguments']);
  const isFunction = fn !== undefined && FUNCTIONS.has(String(fn['type']));
  const isPlain =
    isFunction && fn['generator'] !== true && (fn['async'] === true || givesNothingBack(fn));
  return isPlain ? undefined : { node: call, form: hook };
}

function usesOf(sourceCode: SourceCode, specifier: NodeRecord): readonly NodeRecord[] {
  return declaredVariablesAt(sourceCode, asNode(specifier)).flatMap((variable) =>
    variable.references.flatMap((reference) => {
      const identifier: unknown = reference.identifier;
      return isRecord(identifier) ? [identifier] : [];
    }),
  );
}

function specifierFindings(sourceCode: SourceCode, specifier: NodeRecord): readonly Finding[] {
  if (specifier['type'] === 'ImportNamespaceSpecifier') {
    return [{ node: specifier, form: 'import *' }];
  }
  const name = nameOrValueOf(specifier['imported']) ?? 'default';
  if (PLUGIN_ONLY_NAMES.has(name) || name === 'default') return [{ node: specifier, form: name }];
  const judged = (use: NodeRecord): Finding | undefined => {
    if (name === TEST_NAME) return testUse(sourceCode, use);
    return HOOKS.has(name) ? hookUse(name, use) : undefined;
  };
  return usesOf(sourceCode, specifier).flatMap((use) => judged(use) ?? []);
}

function statementFindings(sourceCode: SourceCode, statement: NodeRecord): readonly Finding[] {
  if (statement['type'] === 'ImportDeclaration') {
    return nodesOf(statement['specifiers']).flatMap((specifier) =>
      specifierFindings(sourceCode, specifier),
    );
  }
  if (statement['type'] === 'ExportAllDeclaration') return [{ node: statement, form: 'export *' }];
  return nodesOf(statement['specifiers']).map((specifier) => ({
    node: specifier,
    form: nameOrValueOf(specifier['local']) ?? TEST_NAME,
  }));
}

function reportFinding(context: Context, { node, form, rewrite }: Finding): void {
  if (rewrite === undefined) {
    context.report({
      node: asNode(node),
      messageId: 'fallbackPluginTest',
      data: { form: String(form) },
    });
    return;
  }
  context.report({
    node: asNode(node),
    messageId: 'autoPluginTest',
    fix: (fixer) => fixer.replaceTextRange([rewrite.range[0], rewrite.range[1]], rewrite.text),
  });
}

function reportImport(context: Context, declaration: NodeRecord): void {
  const source = childOf(declaration, 'source');
  if (source === undefined) return;
  const quote = textOf(context.sourceCode, source).charAt(0);
  const [start, end] = rangeOf(source);
  context.report({
    node: asNode(declaration),
    messageId: 'autoPluginImport',
    fix: (fixer) => fixer.replaceTextRange([start, end], `${quote}${RUNNER}${quote}`),
  });
}

export function reportPluginTests(context: Context, program: NodeRecord): void {
  const statements = nodesOf(program['body']).filter(
    (statement) => stringTextOf(statement['source']) === PLUGIN,
  );
  const findings = statements.flatMap((statement) =>
    statementFindings(context.sourceCode, statement),
  );
  for (const finding of findings) reportFinding(context, finding);
  if (findings.length > 0) return;
  for (const statement of statements) reportImport(context, statement);
}
