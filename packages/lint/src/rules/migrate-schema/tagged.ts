import { asRecord, enclosing, isHostNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { keepsFix } from '../../kit/keep-comments.ts';
import { declaredVariablesAt, isCallNode } from '../../kit/node-guards.ts';
import type { CallNode } from '../../kit/node-guards.ts';
import { nameOf } from './model.ts';
import {
  KIND_KEY,
  casesOf,
  constInitOf,
  elementsOf,
  isPipedStep,
  isSchemaCall,
  isTagPipe,
  isTaggedElement,
  isZodCall,
  isZodName,
  membersOf,
  pipeOf,
  taggedMemberOf,
  textOf,
  variantOf,
} from './tagged-shape.ts';
import type { SchemaFile, TaggedMember, Variant } from './tagged-shape.ts';

const RULE_NAME = 'migrate-schema';
const DISABLE = Object.freeze(/^\s*(?:eslint|oxlint|rslint)-disable(?:-next-line|-line)?(?=\s|$)/u);

interface TaggedRewrite {
  readonly kind: 'rewrite';
  readonly messageId: 'autoTaggedStruct' | 'autoTaggedUnion';
  readonly range: readonly [number, number];
  readonly text: string;
}

interface TaggedReport {
  readonly kind: 'report';
  readonly messageId: 'fallbackTagged' | 'fallbackTaggedWire';
}

export type TaggedPlan = TaggedRewrite | TaggedReport;

const UNMAPPED: TaggedReport = Object.freeze({ kind: 'report', messageId: 'fallbackTagged' });
const ON_THE_WIRE: TaggedReport = Object.freeze({
  kind: 'report',
  messageId: 'fallbackTaggedWire',
});

function openedObject({ tagText, fields }: Variant): string {
  const { properties } = fields;
  const separator = Array.isArray(properties) && properties.length > 0 ? ',' : ' ';
  return `z.object({ ${KIND_KEY}: z.literal(${tagText})${separator}`;
}

const wholeObject = (file: SchemaFile, variant: Variant): string =>
  `${openedObject(variant)}${textOf(file, variant.fields).slice(1)})`;

function structRewrite(file: SchemaFile, call: CallNode): TaggedRewrite | undefined {
  const variant = variantOf(file, call);
  const [tagNode] = call.arguments;
  if (variant === undefined || tagNode === undefined) return undefined;
  const [start, end] = rangeOf(call);
  const [open] = rangeOf(variant.fields);
  const isWrapped = file.sourceCode.text.slice(rangeOf(tagNode)[1], open).includes('(');
  return {
    kind: 'rewrite',
    messageId: 'autoTaggedStruct',
    range: isWrapped ? [start, end] : [start, open + 1],
    text: isWrapped ? wholeObject(file, variant) : openedObject(variant),
  };
}

function unionRewrite(expression: CallNode, members: string): TaggedRewrite {
  return {
    kind: 'rewrite',
    messageId: 'autoTaggedUnion',
    range: rangeOf(expression),
    text: `z.discriminatedUnion('${KIND_KEY}', ${members})`,
  };
}

function casesRewrite(file: SchemaFile, call: CallNode): TaggedRewrite | undefined {
  const cases = casesOf(file, call)?.map((variant) => wholeObject(file, variant));
  return cases === undefined ? undefined : unionRewrite(call, `[${cases.join(', ')}]`);
}

function listRewrite(file: SchemaFile, call: CallNode): TaggedRewrite | undefined {
  const pipe = pipeOf(file, call);
  const [array] = call.arguments;
  if (array === undefined || membersOf(file, call) === undefined) return undefined;
  if (pipe !== undefined && !isTagPipe(pipe)) return undefined;
  return unionRewrite(pipe ?? call, textOf(file, array));
}

function rewriteOf(file: SchemaFile, call: CallNode): TaggedRewrite | undefined {
  if (isRecord(call['typeArguments'])) return undefined;
  if (isSchemaCall(file, call, 'TaggedStruct')) return structRewrite(file, call);
  if (isSchemaCall(file, call, 'TaggedUnion')) return casesRewrite(file, call);
  return listRewrite(file, call);
}

function isTypeUse(use: NodeRecord): boolean {
  let parent = parentOf(use);
  while (parent?.['type'] === 'TSQualifiedName') parent = parentOf(parent);
  return parent?.['type'] === 'TSTypeQuery' || parent?.['type'] === 'TSTypeReference';
}

function unionAround(file: SchemaFile, element: NodeRecord): CallNode | undefined {
  const array = parentOf(element);
  if (array?.['type'] !== 'ArrayExpression') return undefined;
  const call = parentOf(array);
  return isSchemaCall(file, call, 'Union') || isZodCall(file, call, 'discriminatedUnion')
    ? call
    : undefined;
}

function isUntypedName(id: unknown): boolean {
  return isRecord(id) && nameOf(id) !== undefined && !isRecord(id['typeAnnotation']);
}

function isLocalConst(declarator: NodeRecord, value: NodeRecord): boolean {
  const declaration = parentOf(declarator);
  return (
    declarator['type'] === 'VariableDeclarator' &&
    declarator['init'] === value &&
    isUntypedName(declarator['id']) &&
    declaration?.['kind'] === 'const' &&
    parentOf(declaration)?.['type'] !== 'ExportNamedDeclaration'
  );
}

function valueUsesOf(file: SchemaFile, declarator: NodeRecord): readonly NodeRecord[] {
  return declaredVariablesAt(file.sourceCode, declarator)
    .flatMap((variable) => variable.references)
    .flatMap(({ identifier }) => (isHostNode(identifier) ? [asRecord(identifier)] : []))
    .filter((use) => use !== declarator['id'] && !isTypeUse(use));
}

function holdersOf(file: SchemaFile, expression: NodeRecord): readonly CallNode[] | undefined {
  const inline = unionAround(file, expression);
  if (inline !== undefined) return [inline];
  const declarator = parentOf(expression);
  if (declarator === undefined || !isLocalConst(declarator, expression)) return undefined;
  const uses = valueUsesOf(file, declarator);
  const holders = uses.flatMap((use) => unionAround(file, use) ?? []);
  return holders.length === uses.length ? holders : undefined;
}

function linkedToUnion(file: SchemaFile, union: CallNode): readonly CallNode[] | undefined {
  const holders = holdersOf(file, pipeOf(file, union) ?? union);
  const members = membersOf(file, union);
  return holders === undefined || members === undefined ? undefined : [...holders, ...members];
}

function isWritten(file: SchemaFile, call: CallNode): boolean {
  const rewrite = rewriteOf(file, call);
  if (rewrite === undefined || !isZodName(file, call)) return false;
  const [start, end] = rewrite.range;
  return keepsFix(file.sourceCode, { range: [start, end], text: rewrite.text });
}

function linkedTo(file: SchemaFile, call: CallNode): readonly CallNode[] | undefined {
  if (isZodCall(file, call, 'object') || isZodCall(file, call, 'discriminatedUnion')) return [];
  if (!isWritten(file, call)) return undefined;
  return isSchemaCall(file, call, 'Union') ? linkedToUnion(file, call) : holdersOf(file, call);
}

function disablesRule(comment: string): boolean {
  const found = DISABLE.exec(comment)?.[0];
  if (found === undefined) return false;
  const [rules = ''] = comment.slice(found.length).split(/\s-{2,}\s/u);
  return rules.trim() === '' || rules.includes(RULE_NAME);
}

function staysInFile(file: SchemaFile, root: CallNode): boolean {
  const seen = new Set<CallNode>();
  const waiting = [root];
  for (let call = waiting.pop(); call !== undefined; call = waiting.pop()) {
    if (seen.has(call)) continue;
    seen.add(call);
    const linked = linkedTo(file, call);
    if (linked === undefined) return false;
    waiting.push(...linked);
  }
  const comments = seen.size === 1 ? [] : file.sourceCode.getAllComments();
  return !comments.some(({ value }) => disablesRule(value));
}

function isPlainUnion(file: SchemaFile, call: CallNode): boolean {
  if (!isSchemaCall(file, call, 'Union') || pipeOf(file, call) !== undefined) return false;
  const elements = elementsOf(call);
  return elements.length === 0 || !elements.every((element) => isTaggedElement(file, element));
}

function planCall(file: SchemaFile, call: CallNode, used: TaggedMember): TaggedPlan | undefined {
  if (used === 'toTaggedUnion') return isPipedStep(file, call) ? undefined : UNMAPPED;
  if (isPlainUnion(file, call)) return undefined;
  const rewrite = rewriteOf(file, call);
  if (rewrite === undefined) return UNMAPPED;
  return staysInFile(file, call) ? rewrite : ON_THE_WIRE;
}

export function planTagged(
  file: SchemaFile,
  member: NodeRecord,
  used: TaggedMember,
): TaggedPlan | undefined {
  const call = parentOf(member);
  if (isCallNode(call) && call.callee === member) return planCall(file, call, used);
  return used === 'Union' ? undefined : UNMAPPED;
}

function isKeptCall(file: SchemaFile, node: NodeRecord): boolean {
  if (!isCallNode(node)) return false;
  const used = taggedMemberOf(file, node);
  return used !== undefined && planCall(file, node, used)?.kind === 'report';
}

export function isInsideKept(file: SchemaFile, node: NodeRecord): boolean {
  return enclosing(node, (ancestor) => isKeptCall(file, ancestor)) !== undefined;
}

export function isKeptName(file: SchemaFile, identifier: unknown): boolean {
  let node = isRecord(identifier) ? constInitOf(file, identifier) : undefined;
  while (isCallNode(node) && taggedMemberOf(file, node) === undefined) {
    node = node.callee['object'] ?? node.callee;
  }
  return isCallNode(node) && isKeptCall(file, node);
}
