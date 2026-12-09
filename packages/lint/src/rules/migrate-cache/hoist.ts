import type { Node, SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreNames, isFunctionNode } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { anchorStart } from '../../kit/comment-anchor.ts';
import { programOf } from './memo-reach.ts';
import { listOf } from '../../kit/node-guards.ts';

export { isProvidedOp, programOf, reachesRunner, useWrapperOf } from './memo-reach.ts';

export interface HoistPlan {
  readonly declaration: NodeRecord;
  readonly host: NodeRecord;
  readonly name: string;
}

export interface RangeEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

function factoryNameOf(fn: NodeRecord): string | undefined {
  const build = parentOf(fn);
  const args = build?.['arguments'];
  if (build === undefined || !Array.isArray(args) || args[0] !== fn) return undefined;
  const factory = build['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return undefined;
  const callee = factory['callee'];
  return isRecord(callee) && callee['type'] === 'Identifier' ? String(callee['name']) : undefined;
}

function isOpFunction(fn: NodeRecord, names: CoreNames): boolean {
  const local = factoryNameOf(fn);
  if (local === undefined) return false;
  return names.get(local) === 'op' || (!names.has(local) && isEmitted(local, 'op'));
}

function patternNames(pattern: unknown, out: Set<string>): void {
  if (!isRecord(pattern)) return;
  switch (pattern['type']) {
    case 'Identifier':
      out.add(String(pattern['name']));
      return;
    case 'ObjectPattern':
      for (const property of nodesOf(pattern['properties'])) {
        patternNames(
          property['type'] === 'Property' ? property['value'] : property['argument'],
          out,
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of listOf(pattern['elements'])) patternNames(element, out);
      return;
    case 'AssignmentPattern':
      patternNames(pattern['left'], out);
      return;
    case 'RestElement':
      patternNames(pattern['argument'], out);
      return;
    default:
  }
}

const DECLARING_IDS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ClassDeclaration',
  'ClassExpression',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSEnumDeclaration',
]);

function walk(
  root: NodeRecord,
  skip: NodeRecord | undefined,
  visit: (node: NodeRecord) => void,
): void {
  if (root === skip) return;
  visit(root);
  for (const child of childNodes(root)) walk(child, skip, visit);
}

function declaredNames(root: NodeRecord, skip: NodeRecord | undefined): ReadonlySet<string> {
  const names = new Set<string>();
  walk(root, skip, (node) => {
    const type = String(node['type']);
    if (type === 'VariableDeclarator') patternNames(node['id'], names);
    if (type === 'CatchClause') patternNames(node['param'], names);
    if (type === 'ImportSpecifier' || type === 'ImportDefaultSpecifier') {
      patternNames(node['local'], names);
    }
    if (type === 'ImportNamespaceSpecifier') patternNames(node['local'], names);
    if (DECLARING_IDS.has(type)) patternNames(node['id'], names);
    if (isFunctionNode(node)) {
      for (const param of listOf(node['params'])) patternNames(param, names);
    }
  });
  return names;
}

function isNameRead(node: NodeRecord, parent: NodeRecord | undefined): boolean {
  if (node['type'] !== 'Identifier') return false;
  const key =
    parent?.['key'] === node && parent['computed'] !== true && parent['shorthand'] !== true;
  const member =
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true;
  return !key && !member;
}

function readNames(root: NodeRecord): {
  readonly names: ReadonlySet<string>;
  readonly dynamic: boolean;
} {
  const names = new Set<string>();
  let dynamic = false;
  const visit = (node: NodeRecord, parent: NodeRecord | undefined): void => {
    const type = node['type'];
    if (type === 'ThisExpression' || type === 'Super') dynamic = true;
    if (isNameRead(node, parent)) names.add(String(node['name']));
    for (const child of childNodes(node)) visit(child, node);
  };
  visit(root, undefined);
  if (names.has('arguments')) dynamic = true;
  return { names, dynamic };
}

function hostStatement(fn: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord = fn;
  for (;;) {
    const parent = parentOf(current);
    if (parent === undefined) return undefined;
    if (parent['type'] === 'Program' || parent['type'] === 'BlockStatement') return current;
    current = parent;
  }
}

function parentOrNone(node: NodeRecord | undefined): NodeRecord | undefined {
  return node === undefined ? undefined : parentOf(node);
}

function declaredName(declarator: NodeRecord | undefined, wrapper: NodeRecord): string | undefined {
  const id = declarator?.['id'];
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== wrapper) {
    return undefined;
  }
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

function isSingleConst(declaration: NodeRecord | undefined): declaration is NodeRecord {
  return (
    declaration?.['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const' &&
    listOf(declaration['declarations']).length === 1
  );
}

interface HoistSite {
  readonly declarator: NodeRecord;
  readonly declaration: NodeRecord;
  readonly fn: NodeRecord;
  readonly name: string;
}

function hoistSiteOf(wrapper: NodeRecord): HoistSite | undefined {
  const declarator = parentOf(wrapper);
  const declaration = parentOrNone(declarator);
  const block = parentOrNone(declaration);
  const fn = parentOrNone(block);
  const name = declaredName(declarator, wrapper);
  if (declarator === undefined || name === undefined || !isSingleConst(declaration)) {
    return undefined;
  }
  if (block?.['type'] !== 'BlockStatement' || fn === undefined || !isFunctionNode(fn)) {
    return undefined;
  }
  return { declarator, declaration, fn, name };
}

function readsSurviveHoist(call: NodeRecord, host: NodeRecord): boolean {
  const reads = readNames(call);
  if (reads.dynamic) return false;
  const insideCall = declaredNames(call, undefined);
  const free = [...reads.names].filter((entry) => !insideCall.has(entry));
  const inHost = declaredNames(host, call);
  const after = laterNames(host);
  return !free.some((entry) => inHost.has(entry) || after.has(entry));
}

export function planHoist(call: NodeRecord, wrapper: NodeRecord): HoistPlan | undefined {
  const site = hoistSiteOf(wrapper);
  const program = programOf(call);
  if (site === undefined || program === undefined) return undefined;
  if (!isOpFunction(site.fn, coreNames(asNode(program)))) return undefined;
  const host = hostStatement(site.fn);
  if (host === undefined || !readsSurviveHoist(call, host)) return undefined;
  if (declaredNames(program, site.declarator).has(site.name)) return undefined;
  return { declaration: site.declaration, host, name: site.name };
}

export function hoistsFromGenerator(call: NodeRecord, wrapper: NodeRecord): boolean {
  const site = hoistSiteOf(wrapper);
  const program = programOf(call);
  if (site === undefined || program === undefined || site.fn['generator'] !== true) return false;
  const host = hostStatement(site.fn);
  if (host === undefined || !readsSurviveHoist(call, host)) return false;
  return !declaredNames(program, site.declarator).has(site.name);
}

function laterNames(host: NodeRecord): ReadonlySet<string> {
  const body = parentOf(host)?.['body'];
  const names = new Set<string>();
  if (!Array.isArray(body)) return names;
  const siblings = nodesOf(body);
  for (const sibling of siblings.slice(siblings.indexOf(host) + 1)) {
    const statement =
      sibling['type'] === 'ExportNamedDeclaration' && isRecord(sibling['declaration'])
        ? sibling['declaration']
        : sibling;
    if (statement['type'] === 'ClassDeclaration') patternNames(statement['id'], names);
    if (statement['type'] !== 'VariableDeclaration') continue;
    for (const declarator of nodesOf(statement['declarations'])) {
      patternNames(declarator['id'], names);
    }
  }
  return names;
}

export function hoistEdits(
  sourceCode: SourceCode,
  plan: HoistPlan,
  declarationText: string,
): readonly RangeEdit[] {
  const text = sourceCode.text;
  const insertAt = anchorStart(sourceCode, plan.host);
  const hostStart = rangeOf(plan.host)[0];
  const lineStart = text.lastIndexOf('\n', insertAt - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, hostStart))?.[0] ?? '';
  const [from, to] = rangeOf(plan.declaration);
  const declStart = text.lastIndexOf('\n', from - 1) + 1;
  const alone = /^[ \t]*$/.test(text.slice(declStart, from));
  const tail = /^[ \t]*\r?\n/.exec(text.slice(to));
  return [
    { range: [insertAt, insertAt], text: `${declarationText}\n${indent}` },
    alone && tail !== null
      ? { range: [declStart, to + tail[0].length], text: '' }
      : { range: [from, to], text: '' },
  ];
}

export function programNode(node: Node): Node | undefined {
  const program = programOf(asRecord(node));
  return program === undefined ? undefined : asNode(program);
}
