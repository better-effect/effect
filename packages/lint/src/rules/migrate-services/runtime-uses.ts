import { emittedName } from '../../kit/emitted-names.ts';
import type { ESTree, SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { runtimeExitReads } from './runtime-exit.ts';
import { directMemberFindings, memberFinding, slotOf } from './runtime-member.ts';
import type { RuntimeFinding } from './runtime-member.ts';
import { movesIntoWrapper } from './runtime-operand.ts';
import { runWrapperErrors } from './run-wrapper-errors.ts';
import { collectEffectBindings, resolveEffectMember } from '../../kit/effect-bindings.ts';
import { siteNameOf, withOpName } from '../../kit/op-naming.ts';
import { effectMemberOf } from '../../kit/call-shapes.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { cacheFlatMapQueryAt } from '../migrate-gen/cache-read.ts';
import { cacheGetMemoOf, memoCallOf } from '../migrate-cache/memo-names.ts';
import type { MemoNames } from '../migrate-cache/memo-names.ts';
import { effectFormOf } from '../migrate-combinators/suggest.ts';
import { descendantsOf } from './edits.ts';
import type { Edit } from './edits.ts';
import type { Bindings } from './layers.ts';

function isNonReference(node: NodeRecord, parent: NodeRecord): boolean {
  return (
    (parent['type'] === 'MemberExpression' &&
      parent['property'] === node &&
      parent['computed'] !== true) ||
    (parent['type'] === 'Property' &&
      parent['key'] === node &&
      parent['computed'] !== true &&
      parent['shorthand'] !== true)
  );
}

export function programOf(node: NodeRecord): NodeRecord | undefined {
  let program: NodeRecord | undefined = node;
  while (program !== undefined && program['type'] !== 'Program') program = parentOf(program);
  return program;
}

function isProgram(value: unknown): value is ESTree.Program {
  return isRecord(value) && value['type'] === 'Program';
}

function flatMapReadQuery(
  sourceCode: SourceCode,
  operand: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const coreOf = coreCalleeOf(sourceCode);
  const combinatorOf: CoreCallee = (callee) =>
    coreOf(callee) ?? effectFormOf(effectMemberOf(callee, bindings));
  const text = (node: NodeRecord): string => sourceCode.getText(asNode(node));
  return cacheFlatMapQueryAt(operand, bindings, combinatorOf, text, operand);
}

export interface RuntimeFile {
  readonly sourceCode: SourceCode;
  readonly filename: string;
  readonly memoNames: MemoNames;
  readonly bindings: Bindings;
}

export interface RuntimeUses {
  readonly edits: readonly Edit[];
  readonly findings: readonly RuntimeFinding[];
  readonly blocked: boolean;
}

const NO_USES: RuntimeUses = Object.freeze({
  edits: Object.freeze([]),
  findings: Object.freeze([]),
  blocked: false,
});

const BLOCKED_USE: RuntimeUses = Object.freeze({ ...NO_USES, blocked: true });

function cacheReadSpec(file: RuntimeFile, operand: NodeRecord): string {
  const program = programOf(operand);
  if (!isProgram(program) || operand['type'] !== 'CallExpression') return '';
  const bindings = collectEffectBindings(program);
  const memo =
    cacheGetMemoOf(operand, bindings, file.memoNames) ?? memoCallOf(operand, file.memoNames);
  const query =
    memo === undefined
      ? flatMapReadQuery(file.sourceCode, operand, bindings)
      : `ReturnType<typeof ${memo}>`;
  return query === undefined ? '' : `<{ errors: ErrorOf<${query}> }>`;
}

interface RunCall {
  readonly call: NodeRecord;
  readonly operand: NodeRecord;
  readonly options: NodeRecord | undefined;
}

function runOptionsText(
  sourceCode: SourceCode,
  options: NodeRecord | undefined,
  clockOptions: string | undefined,
): string {
  const own = options === undefined ? undefined : sourceCode.getText(asNode(options));
  if (own === undefined) return clockOptions === undefined ? '' : `, ${clockOptions}`;
  return clockOptions === undefined ? `, ${own}` : `, { ...${own}, ...${clockOptions} }`;
}

function wrapperText(sourceCode: SourceCode, name: string, spec: string, effect: string): string {
  const provideName = emittedName(sourceCode, 'provide');
  const use = name === 'use' || provideName === 'use' ? emittedName(sourceCode, 'use') : 'use';
  const context = use === 'use' ? '{ use }' : `{ use: ${use} }`;
  const opName = emittedName(sourceCode, 'op');
  return `${opName}${spec}()(async (${context}) => ${use}(${provideName}(${effect}, await ${use}(${name}))))`;
}

function bareRunText(
  file: RuntimeFile,
  name: string,
  run: RunCall,
  clockOptions: string | undefined,
): string {
  const { sourceCode, filename } = file;
  const { call, operand } = run;
  const site = siteNameOf(filename, sourceCode.getLocFromIndex(rangeOf(call)[0]).line);
  const cacheSpec = cacheReadSpec(file, operand);
  const operandText = sourceCode.getText(asNode(operand));
  const effect = emittedName(sourceCode, 'effect');
  const spec = cacheSpec === '' ? runWrapperErrors(sourceCode, operand, name, effect) : cacheSpec;
  const wrapper = withOpName(wrapperText(sourceCode, name, spec, effect), site);
  const target = `((${effect}) => ${wrapper})(${operandText})`;
  const options = runOptionsText(sourceCode, run.options, clockOptions);
  return `${emittedName(sourceCode, 'run')}(${target}, {}${options})`;
}

function unwrappedEdit(sourceCode: SourceCode, call: NodeRecord, runText: string): Edit {
  const unwrapName = emittedName(sourceCode, 'unwrap');
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression'
    ? { range: rangeOf(parent), text: `${unwrapName}(await ${runText})` }
    : { range: rangeOf(call), text: `${runText}.then(${unwrapName})` };
}

function isCacheConstruction(operand: NodeRecord): boolean {
  const program = programOf(operand);
  const callee = operand['callee'];
  if (!isProgram(program) || operand['type'] !== 'CallExpression' || !isRecord(callee)) {
    return false;
  }
  const bindings = collectEffectBindings(program);
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Cache' && (use.member === 'make' || use.member === 'makeWith');
}

function unmappedUse(member: NodeRecord, at: NodeRecord): RuntimeUses {
  return { ...NO_USES, findings: [memberFinding(member, at)] };
}

function isRunCall(
  sourceCode: SourceCode,
  method: string | undefined,
  args: readonly unknown[],
): boolean {
  if (method !== 'runPromise' && method !== 'runPromiseExit') return false;
  const [operand, options, ...rest] = args;
  if (!isRecord(operand) || rest.length > 0) return false;
  const unmovable = [operand, options].some(
    (arg) =>
      isRecord(arg) && (arg['type'] === 'SequenceExpression' || arg['type'] === 'SpreadElement'),
  );
  return !unmovable && movesIntoWrapper(sourceCode, operand);
}

function exitRunUses(
  file: RuntimeFile,
  name: string,
  run: RunCall,
  clockOptions: string | undefined,
): RuntimeUses {
  const reads = runtimeExitReads(file.sourceCode, run.call, file.bindings);
  const edit = { range: rangeOf(run.call), text: bareRunText(file, name, run, clockOptions) };
  return {
    edits: [edit, ...reads.edits],
    findings: reads.unrecognised.map((node) => ({
      node,
      messageId: 'fallbackExitUsage',
      data: {},
    })),
    blocked: false,
  };
}

function disposalKey(sourceCode: SourceCode, member: NodeRecord): string | undefined {
  const scope = scopeAt(sourceCode, member);
  const isDeclaredInFile = (name: string): boolean =>
    (visibleVariable(scope, name)?.defs.length ?? 0) > 0;
  if (!isDeclaredInFile('Symbol')) return 'Symbol.asyncDispose';
  return isDeclaredInFile('globalThis') ? undefined : 'globalThis.Symbol.asyncDispose';
}

function disposeUses(sourceCode: SourceCode, name: string, member: NodeRecord): RuntimeUses {
  const key = disposalKey(sourceCode, member);
  if (key === undefined) return unmappedUse(member, member);
  const edit = { range: rangeOf(member), text: `${name}[${key}]` };
  return { ...NO_USES, edits: [edit] };
}

function isRunMethod(method: string | undefined): boolean {
  return method === 'runPromise' || method === 'runPromiseExit';
}

function callUses(
  file: RuntimeFile,
  name: string,
  member: NodeRecord,
  call: NodeRecord,
  clockOptions: string | undefined,
): RuntimeUses {
  const args = nodesOf(call['arguments']);
  const [operand, options] = args;
  const method = identifierName(member['property']);
  if (method === 'dispose' && args.length === 0) return disposeUses(file.sourceCode, name, member);
  if (operand !== undefined && isCacheConstruction(operand) && isRunMethod(method))
    return BLOCKED_USE;
  if (operand === undefined || !isRunCall(file.sourceCode, method, args)) {
    return unmappedUse(member, call);
  }
  const run = { call, operand, options };
  if (method === 'runPromiseExit') return exitRunUses(file, name, run, clockOptions);
  const runText = bareRunText(file, name, run, clockOptions);
  return { ...NO_USES, edits: [unwrappedEdit(file.sourceCode, call, runText)] };
}

function isPlainMemberOf(member: NodeRecord, node: NodeRecord): boolean {
  return (
    member['type'] === 'MemberExpression' &&
    member['object'] === node &&
    member['computed'] !== true
  );
}

function callOfMember(member: NodeRecord): NodeRecord | undefined {
  let callee: NodeRecord = member;
  for (let parent = parentOf(callee); parent !== undefined; parent = parentOf(callee)) {
    if (unwrapped(parent) !== unwrapped(callee)) break;
    callee = parent;
  }
  const call = parentOf(callee);
  return call?.['type'] === 'CallExpression' && unwrapped(call['callee']) === unwrapped(member)
    ? call
    : undefined;
}

function wrappedExitFindings(file: RuntimeFile, node: NodeRecord): readonly RuntimeFinding[] {
  const slot = slotOf(node);
  const member = parentOf(slot.node);
  if (
    member?.['type'] !== 'MemberExpression' ||
    member['object'] !== slot.node ||
    identifierName(member['property']) !== 'runPromiseExit'
  ) {
    return [];
  }
  const call = callOfMember(member);
  if (call === undefined) return [];
  return runtimeExitReads(file.sourceCode, call, file.bindings).unrecognised.map((read) => ({
    node: read,
    messageId: 'fallbackExitUsage',
    data: {},
  }));
}

function memberUses(
  file: RuntimeFile,
  name: string,
  member: NodeRecord,
  clockOptions: string | undefined,
): RuntimeUses {
  const call = parentOf(member);
  return call?.['type'] === 'CallExpression' && call['callee'] === member
    ? callUses(file, name, member, call, clockOptions)
    : unmappedUse(member, member);
}

function referenceUses(
  file: RuntimeFile,
  name: string,
  node: NodeRecord,
  clockOptions: string | undefined,
): RuntimeUses {
  const member = parentOf(node);
  if (member === undefined) return BLOCKED_USE;
  if (isNonReference(node, member)) return NO_USES;
  if (isPlainMemberOf(member, node)) return memberUses(file, name, member, clockOptions);
  return {
    ...BLOCKED_USE,
    findings: [...directMemberFindings(node), ...wrappedExitFindings(file, node)],
  };
}

function variableAt(file: RuntimeFile, node: unknown, name: string): unknown {
  return visibleVariable(scopeAt(file.sourceCode, node), name);
}

export function runtimeUseEdits(
  file: RuntimeFile,
  program: NodeRecord,
  name: string,
  skip: ReadonlySet<unknown>,
  clockOptions?: string,
): RuntimeUses {
  const runtimes = new Set([...skip].map((id) => variableAt(file, id, name)));
  const uses = descendantsOf(program)
    .filter(
      (node) =>
        identifierName(node) === name &&
        !skip.has(node) &&
        runtimes.has(variableAt(file, node, name)),
    )
    .map((node) => referenceUses(file, name, node, clockOptions));
  return {
    edits: uses.flatMap((use) => use.edits),
    findings: uses.flatMap((use) => use.findings),
    blocked: uses.some((use) => use.blocked),
  };
}
