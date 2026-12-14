import {
  asNode,
  descendantNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { CliMember, TreeScope } from './bindings.ts';
import { argumentsOf, cliMemberOf, isReference, markBad, markUsed, textOf } from './bindings.ts';

export interface RunModel {
  readonly statement: NodeRecord;
  readonly root: string;
  readonly version: string | undefined;
  readonly deps: string;
  readonly removable: ReadonlySet<string>;
}

export type RunSite =
  | { readonly kind: 'none' }
  | { readonly kind: 'bad' }
  | { readonly kind: 'run'; readonly model: RunModel };

interface RunState {
  root: string | undefined;
  version: string | undefined;
  readonly provided: NodeRecord[];
  readonly provides: NodeRecord[];
  ran: boolean;
}

const PLATFORM_LAYERS: ReadonlySet<string> = new Set(['NodeServices', 'NodeContext']);

function platformRef(scope: TreeScope, node: unknown, owner: string, member: string): boolean {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return false;
  }
  const local = identifierName(node['object']);
  return (
    local !== undefined &&
    scope.platform.get(local) === owner &&
    nameOrValueOf(node['property']) === member
  );
}

function isEffectMember(scope: TreeScope, node: NodeRecord, member: string): boolean {
  if (node['type'] !== 'MemberExpression') return false;
  const used = resolveEffectMember(asNode(node), scope.effect);
  if (used !== undefined) return used.module === 'Effect' && used.member === member;
  return identifierName(node['object']) === 'Effect' && nameOrValueOf(node['property']) === member;
}

function isPipeCall(callee: NodeRecord): boolean {
  return callee['type'] === 'MemberExpression' && nameOrValueOf(callee['property']) === 'pipe';
}

function runUse(scope: TreeScope, node: unknown): CliMember | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  return cliMemberOf(node['callee'], scope.bindings);
}

function versionOf(scope: TreeScope, config: NodeRecord): string | undefined {
  if (config['type'] !== 'ObjectExpression') return undefined;
  for (const property of nodesOf(config['properties'])) {
    if (nameOrValueOf(property['key']) === 'version') {
      const value = property['value'];
      return isRecord(value) ? textOf(scope, value) : undefined;
    }
  }
  return undefined;
}

function runRoot(scope: TreeScope, call: NodeRecord): RunState | undefined {
  const [subject, config] = argumentsOf(call);
  if (subject?.['type'] !== 'Identifier' || config === undefined) {
    markBad(scope, call);
    return undefined;
  }
  markUsed(scope, call);
  return {
    root: identifierName(subject),
    version: versionOf(scope, config),
    provided: [],
    provides: [],
    ran: false,
  };
}

function dataLastState(scope: TreeScope, subject: NodeRecord, call: NodeRecord): RunState {
  const config = argumentsOf(call)[0];
  markUsed(scope, call);
  return {
    root: identifierName(subject),
    version: config === undefined ? undefined : versionOf(scope, config),
    provided: [],
    provides: [],
    ran: false,
  };
}

interface PipeStart {
  readonly state: RunState;
  readonly steps: readonly NodeRecord[];
}

function isDataLastRun(scope: TreeScope, subject: NodeRecord, first: NodeRecord): boolean {
  if (subject['type'] !== 'Identifier') return false;
  const use = runUse(scope, first);
  return use?.module === 'Command' && use.member === 'run';
}

function pipeStart(scope: TreeScope, call: NodeRecord, callee: NodeRecord): PipeStart | undefined {
  const [first, ...rest] = argumentsOf(call);
  const subject = callee['object'];
  if (!isRecord(subject)) return undefined;
  if (first !== undefined && isDataLastRun(scope, subject, first)) {
    return { state: dataLastState(scope, subject, first), steps: rest };
  }
  const state = runOf(scope, subject);
  return state === undefined ? undefined : { state, steps: argumentsOf(call) };
}

function runPipe(scope: TreeScope, call: NodeRecord, callee: NodeRecord): RunState | undefined {
  const start = pipeStart(scope, call, callee);
  if (start === undefined) return undefined;
  for (const step of start.steps) {
    if (!applyStep(scope, start.state, step)) {
      markBad(scope, call);
      return undefined;
    }
  }
  return start.state;
}

function applyStep(scope: TreeScope, state: RunState, step: NodeRecord): boolean {
  if (platformRef(scope, step, 'NodeRuntime', 'runMain')) {
    state.ran = true;
    return true;
  }
  const layer = argumentsOf(step);
  if (step['type'] !== 'CallExpression' || layer.length !== 1) return false;
  const callee = step['callee'];
  if (!isRecord(callee) || !isEffectMember(scope, callee, 'provide') || layer[0] === undefined) {
    return false;
  }
  state.provided.push(layer[0]);
  state.provides.push(step);
  markUsed(scope, step);
  return true;
}

function runOf(scope: TreeScope, node: NodeRecord): RunState | undefined {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return undefined;
  const callee = node['callee'];
  if (isPipeCall(callee)) return runPipe(scope, node, callee);
  if (runUse(scope, node)?.member === 'run') return runRoot(scope, node);
  return runWrapped(scope, node, callee);
}

function runWrapped(scope: TreeScope, node: NodeRecord, callee: NodeRecord): RunState | undefined {
  const args = argumentsOf(node);
  if (platformRef(scope, callee, 'NodeRuntime', 'runMain') && args.length === 1) {
    const state = args[0] === undefined ? undefined : runOf(scope, args[0]);
    if (state === undefined) return undefined;
    state.ran = true;
    markUsed(scope, node);
    return state;
  }
  if (!isEffectMember(scope, callee, 'provide') || args.length !== 2) return undefined;
  const inner = args[0] === undefined ? undefined : runOf(scope, args[0]);
  if (inner === undefined || args[1] === undefined) return undefined;
  inner.provided.push(args[1]);
  inner.provides.push(node);
  markUsed(scope, node);
  return inner;
}

function isPlatformLayer(scope: TreeScope, node: NodeRecord): boolean {
  return [...PLATFORM_LAYERS].some((owner) => platformRef(scope, node, owner, 'layer'));
}

function removableLocals(scope: TreeScope, statement: NodeRecord): ReadonlySet<string> {
  const [start, end] = rangeOf(statement);
  const inside = descendantNodes(statement).map((node) => identifierName(node) ?? '');
  const removable = new Set<string>();
  for (const local of new Set(inside)) {
    if (!scope.platform.has(local)) continue;
    const all = descendantNodes(scope.program).filter(
      (node) => identifierName(node) === local && isReference(node),
    );
    const within = all.filter((node) => {
      const [at] = rangeOf(node);
      return at >= start && at < end;
    });
    if (all.length === within.length) removable.add(local);
  }
  return removable;
}

function depsOf(scope: TreeScope, state: RunState): string | undefined {
  const other = state.provided.filter((layer) => !isPlatformLayer(scope, layer));
  if (other.length === 0) return '{}';
  if (other.length === 1 && other[0] !== undefined) return textOf(scope, other[0]);
  const first = state.provides[0];
  if (first !== undefined) markBad(scope, first);
  return undefined;
}

function statementOf(scope: TreeScope): readonly NodeRecord[] {
  return nodesOf(scope.program['body']).filter((node) => node['type'] === 'ExpressionStatement');
}

function runStateOf(scope: TreeScope, statement: NodeRecord): RunState | undefined {
  const expression = statement['expression'];
  return isRecord(expression) ? runOf(scope, expression) : undefined;
}

function badAll(scope: TreeScope, calls: readonly NodeRecord[]): RunSite {
  for (const call of calls) markBad(scope, call);
  return { kind: 'bad' };
}

function siteOf(scope: TreeScope, statement: NodeRecord, state: RunState, root: string): RunSite {
  const deps = depsOf(scope, state);
  if (deps === undefined) return { kind: 'bad' };
  const model = {
    statement,
    root,
    version: state.version,
    deps,
    removable: removableLocals(scope, statement),
  };
  return { kind: 'run', model };
}

export function runSiteOf(scope: TreeScope): RunSite {
  const runCalls = descendantNodes(scope.program).filter(
    (node) => runUse(scope, node)?.member === 'run' && runUse(scope, node)?.module === 'Command',
  );
  if (runCalls.length === 0) return { kind: 'none' };
  if (runCalls.length > 1) return badAll(scope, runCalls);
  for (const statement of statementOf(scope)) {
    const state = runStateOf(scope, statement);
    const root = state?.root;
    if (state?.ran === true && root !== undefined) return siteOf(scope, statement, state, root);
  }
  return badAll(scope, runCalls);
}
