import type { Node, SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreNames, enclosingFunction, isFunctionNode, localNameOf } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { anchorStart } from '../../kit/comment-anchor.ts';

/** Where a cache construction moves to: in front of `host`, with the declaration `declaration` removed from its op body. */
export interface HoistPlan {
  readonly declaration: NodeRecord;
  readonly host: NodeRecord;
  readonly name: string;
}

/** An edit as a replacement of a range. */
export interface RangeEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** The program node above `node`, when the host links parents. */
export function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

/** The name a callee calls: an identifier, or the property of a member access (a computed one only by a string key). */
function calledName(callee: NodeRecord): unknown {
  if (callee['type'] === 'Identifier') return callee['name'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const property = callee['property'] as NodeRecord | undefined;
  return callee['computed'] === true ? stringTextOf(property) : property?.['name'];
}

/** The local name `use` has where `call` is written: what the enclosing body destructures it to, else `use`. */
function useNameAt(call: NodeRecord): string {
  return localNameOf(enclosingFunction(call), 'use');
}

/** True when `callee` calls the `use` of the body around `call`: its local name, or `<ctx>.use`. */
function isUseCallee(callee: NodeRecord, call: NodeRecord): boolean {
  if (callee['type'] === 'Identifier') return callee['name'] === useNameAt(call);
  return calledName(callee) === 'use';
}

/** True when `callee` may call a `use` for a call at `call`: the check of `isUseCallee`, or the literal name of an outer op's `use`. */
function isUseLike(callee: NodeRecord, call: NodeRecord): boolean {
  return isUseCallee(callee, call) || calledName(callee) === 'use';
}

/** True when `name` may be a `use` at `call`: the local name of this body's `use`, or the literal `use` (an outer op's). */
function mayBeUse(name: unknown, call: NodeRecord): boolean {
  return name === 'use' || name === useNameAt(call);
}

/**
 * True when `call` is an argument of `<object>[use](...)`: a computed key read from a variable that may be `use`, which
 * may or may not be the op runner, so no rewrite of the call is safe.
 */
function isUnresolvedUse(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const property = callee['property'];
  return (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] === true &&
    isRecord(property) &&
    property['type'] === 'Identifier' &&
    mayBeUse(property['name'], call)
  );
}

/** The `await use(<call>)` expression around a construction, or undefined. */
export function useWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const outer = parentOf(call);
  if (outer?.['type'] !== 'CallExpression') return undefined;
  const args = outer['arguments'] as readonly NodeRecord[];
  const callee = outer['callee'];
  if (args.length !== 1 || args[0] !== call || !isRecord(callee)) return undefined;
  if (!isUseCallee(callee, call)) return undefined;
  const wrapper = parentOf(outer);
  return wrapper?.['type'] === 'AwaitExpression' ? wrapper : undefined;
}

/**
 * True when a memo written in place of `call` would be handed to a `use` call, which runs ops and cannot run a plain
 * function: `<object>[use](call)` (T-1376), or `call` as an argument of a `use` call other than the `await use(call)` the
 * rewrite removes, such as a `use` that is not awaited or has more arguments (T-1381).
 */
function reachesUse(call: NodeRecord): boolean {
  if (isUnresolvedUse(call)) return true;
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee) || !isUseLike(callee, call)) {
    return false;
  }
  const args = outer['arguments'] as readonly NodeRecord[];
  return args.includes(call) && useWrapperOf(call) === undefined;
}

/**
 * True for a callee that names core `member` (`run`, `provide`): imported from core under any local name, or, before the
 * import is added, spelled `member` or the alias the codemod writes when the file declares its own.
 */
function isCoreMember(
  callee: NodeRecord,
  program: NodeRecord | undefined,
  member: string,
): boolean {
  if (callee['type'] !== 'Identifier' || program === undefined) return false;
  const local = String(callee['name']);
  const names = coreNames(asNode(program));
  return names.get(local) === member || (!names.has(local) && isEmitted(local, member));
}

/** True when `call` is an argument of a core `run` call (T-1386): `run` would then receive a plain function. */
function reachesRun(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const args = outer['arguments'] as readonly NodeRecord[];
  return args.includes(call) && isCoreMember(callee, programOf(call), 'run');
}

/**
 * True when `call` is the op argument of a core `provide(call, deps)` (T-1414): the wrapper that migrate-services writes
 * around `rt.runPromise(call)`. `provide` takes an op, so an effect `f(memo)` standing in for `call` is what it expects.
 */
export function isProvidedOp(call: NodeRecord): boolean {
  const outer = parentOf(call);
  const callee = outer?.['callee'];
  if (outer?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const first = (outer['arguments'] as readonly unknown[])[0];
  return first === call && isCoreMember(callee, programOf(call), 'provide');
}

/**
 * True when a memo written in place of `call` would be handed to something that runs ops: a `use` call the rewrite
 * cannot remove (T-1376, T-1381), or the op runner `run` (T-1386). `runOrThrow` was dropped (DL-26), so `run` is the
 * only runner.
 */
export function reachesRunner(call: NodeRecord): boolean {
  return reachesUse(call) || reachesRun(call);
}

/** The local name of `factory` in `factory(...)(fn)` when `fn` is its first argument; undefined otherwise. */
function factoryNameOf(fn: NodeRecord): string | undefined {
  const build = parentOf(fn);
  const args = build?.['arguments'];
  if (build === undefined || !Array.isArray(args) || args[0] !== fn) return undefined;
  const factory = build['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return undefined;
  const callee = factory['callee'];
  return isRecord(callee) && callee['type'] === 'Identifier' ? String(callee['name']) : undefined;
}

/** True for the body function of `op(...)(fn)`, with `op` imported from core or, before the import is added, spelled `op`. */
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
      for (const property of pattern['properties'] as readonly NodeRecord[]) {
        patternNames(
          property['type'] === 'Property' ? property['value'] : property['argument'],
          out,
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of pattern['elements'] as readonly unknown[]) patternNames(element, out);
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

/** Visits `root` and everything below it, except the subtree `skip`. */
function walk(
  root: NodeRecord,
  skip: NodeRecord | undefined,
  visit: (node: NodeRecord) => void,
): void {
  if (root === skip) return;
  visit(root);
  for (const child of childNodes(root)) walk(child, skip, visit);
}

/** Every name bound by a declaration, parameter, import or catch clause below `root`, outside `skip`. */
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
      for (const param of node['params'] as readonly unknown[]) patternNames(param, names);
    }
  });
  return names;
}

/** True for an identifier that reads a name: not a property key and not a member name. */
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

/** Names the subtree reads (property keys and member names excluded) plus whether it reads `this` or `arguments`. */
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

/** The statement (child of a block or the module) that holds `fn`. */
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

/** The name of the declarator `<identifier> = <wrapper>`; undefined for any other node. */
function declaredName(declarator: NodeRecord | undefined, wrapper: NodeRecord): string | undefined {
  const id = declarator?.['id'];
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== wrapper) {
    return undefined;
  }
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

/** True for a `const` declaration with a single declarator. */
function isSingleConst(declaration: NodeRecord | undefined): declaration is NodeRecord {
  return (
    declaration?.['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const' &&
    (declaration['declarations'] as readonly unknown[]).length === 1
  );
}

/** `const name = <wrapper>`, alone in its declaration, as a statement of a function body block. */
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

/** True when nothing the construction reads is bound in the host statement or declared after it, and it reads no `this`. */
function readsSurviveHoist(call: NodeRecord, host: NodeRecord): boolean {
  const reads = readNames(call);
  if (reads.dynamic) return false;
  const insideCall = declaredNames(call, undefined);
  const free = [...reads.names].filter((entry) => !insideCall.has(entry));
  const inHost = declaredNames(host, call);
  const after = laterNames(host);
  return !free.some((entry) => inHost.has(entry) || after.has(entry));
}

/**
 * Plan for moving `const name = await use(<call>)` out of an op body, or undefined when the declaration is not that
 * shape, the memo reads a name bound inside the host statement, or the name is taken anywhere in the file.
 */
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

/**
 * True when `planHoist` will move `const name = yield* <call>` out of the generator `fn` once migrate-gen has made `fn`
 * an op body (T-1317, T-1399): the same declaration, read checks and name check, taken before the rewrite. migrate-gen
 * keeps `typeof name` in the op spec for such a local, which becomes a module name (T-1395).
 */
export function hoistsFromGenerator(call: NodeRecord, wrapper: NodeRecord): boolean {
  const site = hoistSiteOf(wrapper);
  const program = programOf(call);
  if (site === undefined || program === undefined || site.fn['generator'] !== true) return false;
  const host = hostStatement(site.fn);
  if (host === undefined || !readsSurviveHoist(call, host)) return false;
  return !declaredNames(program, site.declarator).has(site.name);
}

/** Constants and classes declared by the statements that follow `host` (not yet initialised where a hoisted memo would sit). */
function laterNames(host: NodeRecord): ReadonlySet<string> {
  const body = parentOf(host)?.['body'];
  const names = new Set<string>();
  if (!Array.isArray(body)) return names;
  const siblings = body as readonly NodeRecord[];
  for (const sibling of siblings.slice(siblings.indexOf(host) + 1)) {
    const statement =
      sibling['type'] === 'ExportNamedDeclaration' && isRecord(sibling['declaration'])
        ? sibling['declaration']
        : sibling;
    if (statement['type'] === 'ClassDeclaration') patternNames(statement['id'], names);
    if (statement['type'] !== 'VariableDeclaration') continue;
    for (const declarator of statement['declarations'] as readonly NodeRecord[]) {
      patternNames(declarator['id'], names);
    }
  }
  return names;
}

/** Edits that insert `declarationText` before the host statement and remove the declaration from the op body. */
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

/** The program node of a node. */
export function programNode(node: Node): Node | undefined {
  const program = programOf(asRecord(node));
  return program === undefined ? undefined : asNode(program);
}
