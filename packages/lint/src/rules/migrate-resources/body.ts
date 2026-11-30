import type { SourceCode } from '@oxlint/plugins';
import { localNameOf } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { quoteOpName, siteNameOf } from '../../kit/op-naming.ts';
import { releaseText } from './release.ts';
import type { ReleaseContext } from './release.ts';
import { identifierNames, valueReadEdits, valueReadText } from './rename.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** What the rule reports on one `acquireRelease` or `addFinalizer` call of an op body. */
export interface SiteReport {
  readonly messageId: string;
  readonly auto: boolean;
}

/** Rewrite of one op body: the edits, the report of each site call, and the call that owns the whole fix. */
export interface BodyPlan {
  readonly edits: readonly Edit[];
  readonly sites: ReadonlyMap<NodeRecord, SiteReport>;
  /** The first rewritten site: it carries the fix of a body that is not inside `Effect.scoped`. */
  readonly owner: NodeRecord | undefined;
}

/** Name of the first finalizer resource; later ones get a counter. */
export const FINALIZER_NAME = 'finalizer';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function effectMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  const used = resolveEffectMember(asNode(callee), bindings);
  return used?.module === 'Effect' ? used.member : undefined;
}

/** `await <use>(<call>)` as an expression: the inner call, when its callee is the body's local `use` name. */
function awaitedUse(node: unknown, useName: string): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'AwaitExpression') return undefined;
  const call = node['argument'];
  if (!isRecord(call) || call['type'] !== 'CallExpression' || nameOf(call['callee']) !== useName) {
    return undefined;
  }
  const args = call['arguments'] as readonly NodeRecord[];
  return args.length === 1 ? args[0] : undefined;
}

interface Site {
  readonly kind: 'acquire' | 'finalizer';
  readonly statement: NodeRecord;
  readonly call: NodeRecord;
  readonly binding: string | undefined;
}

/** The `acquireRelease` site declared by `const x = await use(Effect.acquireRelease(...))`, or undefined. */
function acquireSiteOf(
  statement: NodeRecord,
  bindings: Bindings,
  useName: string,
): Site | undefined {
  const declarations = statement['declarations'] as readonly NodeRecord[];
  const declarator = declarations[0];
  const call = declarator === undefined ? undefined : awaitedUse(declarator['init'], useName);
  const binding = nameOf(declarator?.['id']);
  if (declarations.length !== 1 || call === undefined || binding === undefined) return undefined;
  return effectMember(call, bindings) === 'acquireRelease'
    ? { kind: 'acquire', statement, call, binding }
    : undefined;
}

function siteOf(statement: NodeRecord, bindings: Bindings, useName: string): Site | undefined {
  if (statement['type'] === 'VariableDeclaration') {
    return acquireSiteOf(statement, bindings, useName);
  }
  if (statement['type'] !== 'ExpressionStatement') return undefined;
  const call = awaitedUse(statement['expression'], useName);
  return call !== undefined && effectMember(call, bindings) === 'addFinalizer'
    ? { kind: 'finalizer', statement, call, binding: undefined }
    : undefined;
}

/** What `planBody` collects while it walks the statements of an op body. */
interface PlanState {
  readonly edits: Edit[];
  readonly sites: Map<NodeRecord, SiteReport>;
  /** Resource bindings declared so far; later reads of them become `<name>.value`. */
  readonly bound: Set<string>;
  /** Local name the body binds the context `use` to; the statements the rule writes call it. */
  readonly useName: string;
  /** Every identifier the body uses, which a finalizer name must not take. */
  readonly taken: ReadonlySet<string>;
  owner: NodeRecord | undefined;
  finalizers: number;
}

/** True when a site call has the wrong number or kind of arguments for its kind. */
function hasWrongShape(
  args: readonly NodeRecord[],
  isAcquire: boolean,
  acquire: NodeRecord | undefined,
  acquireText: string | undefined,
): boolean {
  return (
    args.length !== (isAcquire ? 2 : 1) ||
    acquire?.['type'] === 'SpreadElement' ||
    (isAcquire && acquireText === undefined)
  );
}

/** Statement that declares the resource `binding`; later reads of it become `<binding>.value`. */
function acquireStatement(
  sourceCode: SourceCode,
  state: PlanState,
  binding: string,
  acquireText: string,
  releaseText: string,
): string {
  state.bound.add(binding);
  return `await using ${binding} = await ${state.useName}(${emittedName(sourceCode, 'resource')}(${acquireText}, ${releaseText}));`;
}

/** Statement that declares the next free finalizer resource named `finalizer`, `finalizer2`, ... */
function finalizerStatement(
  sourceCode: SourceCode,
  filename: string,
  state: PlanState,
  site: Site,
  releaseText: string,
): string {
  state.finalizers += 1;
  let name =
    state.finalizers === 1 ? FINALIZER_NAME : `${FINALIZER_NAME}${String(state.finalizers)}`;
  while (state.taken.has(name)) {
    state.finalizers += 1;
    name = `${FINALIZER_NAME}${String(state.finalizers)}`;
  }
  const line = sourceCode.text.slice(0, rangeOf(site.statement)[0]).split('\n').length;
  const noop = `${emittedName(sourceCode, 'op')}(${quoteOpName(siteNameOf(filename, line))})(async () => undefined)`;
  return `await using ${name} = await ${state.useName}(${emittedName(sourceCode, 'resource')}(${noop}, ${releaseText}));`;
}

/** The arguments of a site call: an acquire site is `(acquire, release)`, a finalizer site `(release)`. */
function siteArguments(site: Site): {
  readonly args: readonly NodeRecord[];
  readonly isAcquire: boolean;
  readonly acquire: NodeRecord | undefined;
  readonly release: NodeRecord | undefined;
} {
  const args = site.call['arguments'] as readonly NodeRecord[];
  const isAcquire = site.kind === 'acquire';
  return {
    args,
    isAcquire,
    acquire: isAcquire ? args[0] : undefined,
    release: isAcquire ? args[1] : args[0],
  };
}

/** Where the release of a site is written: an acquire site names the binding its release parameter must not hide. */
function releaseContextOf(site: Site): ReleaseContext {
  return site.kind === 'acquire' && site.binding !== undefined ? { hidden: site.binding } : {};
}

/** Plans the rewrite of one `acquireRelease` or `addFinalizer` site: an edit, or the reason it stays as it is. */
function planSite(
  sourceCode: SourceCode,
  bindings: Bindings,
  filename: string,
  state: PlanState,
  site: Site,
): void {
  const { args, isAcquire, acquire, release } = siteArguments(site);
  const acquireText =
    acquire === undefined ? undefined : valueReadText(sourceCode, acquire, state.bound);
  const released = releaseText(sourceCode, bindings, release, state.bound, releaseContextOf(site));
  if (hasWrongShape(args, isAcquire, acquire, acquireText)) {
    state.sites.set(site.call, { messageId: 'fallbackResourceShape', auto: false });
    return;
  }
  if (released.kind !== 'ok') {
    const messageId = released.kind === 'exit' ? 'fallbackReleaseExit' : 'fallbackRelease';
    state.sites.set(site.call, { messageId, auto: false });
    return;
  }
  const text =
    isAcquire && site.binding !== undefined
      ? acquireStatement(sourceCode, state, site.binding, acquireText ?? '', released.text)
      : finalizerStatement(sourceCode, filename, state, site, released.text);
  state.edits.push({ range: rangeOf(site.statement), text });
  state.sites.set(site.call, {
    messageId: isAcquire ? 'autoResource' : 'autoFinalizer',
    auto: true,
  });
  state.owner ??= site.call;
}

/** The statements of an op body function that bind or register resources, rewritten as `await using` declarations. */
export function planBody(
  sourceCode: SourceCode,
  bindings: Bindings,
  fn: NodeRecord,
  filename: string,
): BodyPlan {
  const block = fn['body'];
  const statements =
    isRecord(block) && Array.isArray(block['body']) ? (block['body'] as readonly NodeRecord[]) : [];
  const state: PlanState = {
    edits: [],
    sites: new Map(),
    bound: new Set(),
    useName: localNameOf(fn, 'use'),
    taken: new Set(identifierNames(fn)),
    owner: undefined,
    finalizers: 0,
  };
  for (const statement of statements) {
    const site = siteOf(statement, bindings, state.useName);
    if (site === undefined) state.edits.push(...(valueReadEdits(statement, state.bound) ?? []));
    else planSite(sourceCode, bindings, filename, state, site);
  }
  return { edits: state.edits, sites: state.sites, owner: state.owner };
}

/** Fix over the span of the edits of a body plan: from the first edit to the last. */
export function spanFix(
  sourceCode: SourceCode,
  edits: readonly Edit[],
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const first = edits.reduce<number | undefined>(
    (low, edit) => (low === undefined ? edit.range[0] : Math.min(low, edit.range[0])),
    undefined,
  );
  const last = edits.reduce<number | undefined>(
    (high, edit) => (high === undefined ? edit.range[1] : Math.max(high, edit.range[1])),
    undefined,
  );
  if (first === undefined || last === undefined) return undefined;
  return { range: [first, last], text: applyEdits(sourceCode, [first, last], edits) };
}

/** Nearest enclosing function of a node. */
export function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (
    current !== undefined &&
    current['type'] !== 'ArrowFunctionExpression' &&
    current['type'] !== 'FunctionExpression' &&
    current['type'] !== 'FunctionDeclaration'
  ) {
    current = parentOf(current);
  }
  return current;
}
