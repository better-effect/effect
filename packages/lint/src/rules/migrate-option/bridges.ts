import type { NodeRecord } from '../../kit/ast.ts';
import type { Finding, Representation, Scan } from './representation.ts';
import { editOf, isStableSubject, textOf, wrapInContext } from './representation.ts';
import {
  argumentsOf,
  commentOutside,
  hasSpread,
  operandText,
  representationOfCall,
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

export function bridgeFinding(scan: Scan, call: NodeRecord, member: BridgeMember): Finding {
  return rewriteFinding(
    scan,
    call,
    'autoBridge',
    () => representationOfCall(scan, call),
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
