import { emittedName } from '../../kit/emitted-names.ts';
import type { ESTree, SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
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
}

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

function runPromiseEdit(
  file: RuntimeFile,
  name: string,
  call: NodeRecord,
  operand: NodeRecord,
  runOptions = '{}',
): Edit {
  const { sourceCode, filename } = file;
  const site = siteNameOf(filename, sourceCode.getLocFromIndex(rangeOf(call)[0]).line);
  const wrapper = withOpName(
    `${emittedName(sourceCode, 'op')}${cacheReadSpec(file, operand)}()(async ({ use }) => use(${emittedName(sourceCode, 'provide')}(${sourceCode.getText(asNode(operand))}, await use(${name}))))`,
    site,
  );
  const runName = emittedName(sourceCode, 'run');
  const unwrapName = emittedName(sourceCode, 'unwrap');
  const runText = `${runName}(${wrapper}, {}${runOptions === '{}' ? '' : `, ${runOptions}`})`;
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

function methodUseEdits(
  file: RuntimeFile,
  name: string,
  member: NodeRecord,
  call: NodeRecord,
  args: readonly unknown[],
  runOptions?: string,
): readonly Edit[] | undefined {
  const method = identifierName(member['property']);
  if (method === 'dispose' && args.length === 0) {
    return [{ range: rangeOf(member), text: `${name}[Symbol.asyncDispose]` }];
  }
  const operand: unknown = args[0];
  if (method !== 'runPromise' || args.length !== 1 || !isRecord(operand)) return undefined;
  if (isCacheConstruction(operand)) return undefined;
  return [runPromiseEdit(file, name, call, operand, runOptions)];
}

function isPlainMemberOf(member: NodeRecord, node: NodeRecord): boolean {
  return (
    member['type'] === 'MemberExpression' &&
    member['object'] === node &&
    member['computed'] !== true
  );
}

function referenceUseEdits(
  file: RuntimeFile,
  name: string,
  node: NodeRecord,
  runOptions?: string,
): readonly Edit[] | undefined {
  const member = parentOf(node);
  if (member === undefined) return undefined;
  if (isNonReference(node, member)) return [];
  const call = parentOf(member);
  const args = call?.['arguments'];
  if (!isPlainMemberOf(member, node)) return undefined;
  if (call?.['type'] !== 'CallExpression' || call['callee'] !== member || !Array.isArray(args)) {
    return undefined;
  }
  return methodUseEdits(file, name, member, call, args, runOptions);
}

export function runtimeUseEdits(
  file: RuntimeFile,
  program: NodeRecord,
  name: string,
  skip: ReadonlySet<unknown>,
  runOptions?: string,
): readonly Edit[] | undefined {
  const edits: Edit[] = [];
  for (const node of descendantsOf(program)) {
    if (identifierName(node) !== name || skip.has(node)) continue;
    const used = referenceUseEdits(file, name, node, runOptions);
    if (used === undefined) return undefined;
    edits.push(...used);
  }
  return edits;
}
