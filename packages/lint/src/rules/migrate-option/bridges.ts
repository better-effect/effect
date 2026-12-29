import type { CallExpression, Expression, Node as TsNode, Type } from 'typescript';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { typeArgumentsOf } from '../../kit/type-flags.ts';
import type { Finding, Representation, Scan } from './representation.ts';
import {
  editOf,
  hasKindTag,
  isOptionConstituent,
  isStableSubject,
  representationOfValues,
  textOf,
  wrapInContext,
} from './representation.ts';
import {
  argumentsOf,
  commentOutside,
  hasSpread,
  operandText,
  representationOfOperand,
  unionText,
} from './rewrites.ts';

export type BridgeMember = 'fromNullishOr' | 'fromUndefinedOr' | 'fromNullOr';
export type ExtractMember = 'getOrUndefined' | 'getOrNull';
type TextFor = (operand: NodeRecord, decided: Representation) => string | undefined;

const ABSENT_TESTS: Readonly<Record<BridgeMember, string>> = Object.freeze({
  fromNullishOr: '== null',
  fromUndefinedOr: '=== undefined',
  fromNullOr: '=== null',
});

export function isBridgeMember(member: string): member is BridgeMember {
  return Object.hasOwn(ABSENT_TESTS, member);
}

export function isExtractMember(member: string): member is ExtractMember {
  return member === 'getOrUndefined' || member === 'getOrNull';
}

function rewriteFinding(
  scan: Scan,
  call: NodeRecord,
  messageId: string,
  decide: (operand: NodeRecord) => Representation,
  textFor: TextFor,
): Finding {
  const args = argumentsOf(call);
  const [operand] = args;
  if (args.length !== 1 || operand === undefined || hasSpread(args)) {
    return { node: call, messageId: 'fallbackShape' };
  }
  if (scan.typed === undefined) return { node: call, messageId: 'needsTypes' };
  const decided = decide(operand);
  if (decided === 'undecided') return { node: call, messageId: 'fallbackRepresentation' };
  const text = commentOutside(scan, call, [operand]) ? undefined : textFor(operand, decided);
  return text === undefined
    ? { node: call, messageId: 'fallbackShape' }
    : { node: call, messageId, edit: editOf(call, wrapInContext(call, text)) };
}

export const isCallNode = (node: TsNode): node is CallExpression =>
  'expression' in node && 'arguments' in node;

const mayBeExpression = (node: TsNode): node is Expression => 'parent' in node;

export function contextualTypeOf(scan: Scan, value: NodeRecord): Type | undefined {
  const services = scan.typed;
  const node = services?.toTsNode(asNode(value));
  if (services === undefined || node === undefined || !mayBeExpression(node)) return undefined;
  return services.checker.getContextualType(node);
}

export function representationOfExpected(scan: Scan, expected: Type): Representation | undefined {
  const checker = scan.typed?.checker;
  if (checker === undefined) return undefined;
  const parts = expected.isUnion() ? expected.types : [expected];
  const options = parts.filter((part) => isOptionConstituent(checker, part));
  if (options.length === 0) {
    return parts.some((part) => hasKindTag(checker, part)) ? 'union' : undefined;
  }
  const values = options.flatMap((part) => typeArgumentsOf(checker, part));
  return representationOfValues(checker, values, scan.strict);
}

function expectedRepresentation(scan: Scan, call: NodeRecord): Representation | undefined {
  const expected = contextualTypeOf(scan, call);
  return expected === undefined ? undefined : representationOfExpected(scan, expected);
}

function representationOfBridge(scan: Scan, call: NodeRecord): Representation {
  return expectedRepresentation(scan, call) ?? representationOfOperand(scan, call);
}

export function bridgeFinding(scan: Scan, call: NodeRecord, member: BridgeMember): Finding {
  return rewriteFinding(
    scan,
    call,
    'autoBridge',
    () => representationOfBridge(scan, call),
    (operand, decided) => {
      if (decided === 'plain') {
        const subject = operandText(scan, operand);
        return member === 'fromUndefinedOr' ? subject : `${subject} ?? undefined`;
      }
      if (!isStableSubject(scan, operand)) return undefined;
      const name = textOf(scan, operand);
      return `${name} ${ABSENT_TESTS[member]} ? ${unionText('none', '')} : ${unionText('some', name)}`;
    },
  );
}

export function extractFinding(scan: Scan, call: NodeRecord, member: ExtractMember): Finding {
  return rewriteFinding(
    scan,
    call,
    'autoExtract',
    (operand) => representationOfOperand(scan, operand),
    (operand, decided) => {
      const absent = member === 'getOrNull' ? 'null' : 'undefined';
      if (decided === 'plain') {
        const subject = operandText(scan, operand);
        return member === 'getOrNull' ? `${subject} ?? null` : subject;
      }
      if (!isStableSubject(scan, operand)) return undefined;
      const name = textOf(scan, operand);
      return `${name}.kind === 'some' ? ${name}.value : ${absent}`;
    },
  );
}
