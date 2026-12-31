import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isInside, isRecord, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { messagesOf } from '../catalogue.ts';
import { builtResult, onlyArgument } from './no-unwrap-as-throw/built-result.ts';
import type { BuiltResult } from './no-unwrap-as-throw/built-result.ts';
import { panicAccess } from './no-unwrap-as-throw/panic-call.ts';
import type { PanicAccess } from './no-unwrap-as-throw/panic-call.ts';

const RULE_NAME = 'no-unwrap-as-throw';

const FIXED_KINDS: ReadonlySet<string> = new Set(['defect', 'aborted']);

interface Reading {
  readonly program: Node;
  readonly isUnwrap: (callee: unknown) => boolean;
  readonly isErr: (callee: unknown) => boolean;
}

interface Rewrite {
  readonly access: PanicAccess;
  readonly payload: NodeRecord;
}

function readFile(context: Context, program: Node): Reading {
  return {
    program,
    isUnwrap: exportCallees(context, program, { name: 'unwrap', modules: [] }),
    isErr: exportCallees(context, program, { name: 'err', modules: [] }),
  };
}

function isComputedMember(callee: unknown): boolean {
  return isRecord(callee) && callee['type'] === 'MemberExpression' && callee['computed'] === true;
}

function usesComputedMember(call: NodeRecord, argument: NodeRecord): boolean {
  return isComputedMember(call['callee']) || isComputedMember(argument['callee']);
}

function dropsComment(context: Context, call: NodeRecord, payload: NodeRecord): boolean {
  return context.sourceCode
    .getCommentsInside(asNode(call))
    .some((comment) => !isInside(asRecord(comment), payload));
}

function rewriteOf(
  context: Context,
  reading: Reading,
  call: NodeRecord,
  { payload }: BuiltResult,
): Rewrite | undefined {
  const argument = onlyArgument(call);
  if (argument === undefined || payload === undefined) return undefined;
  if (usesComputedMember(call, argument) || dropsComment(context, call, payload)) return undefined;
  const access = panicAccess(context, reading.program, call);
  return access === undefined ? undefined : { access, payload };
}

function editsOf(context: Context, call: NodeRecord, { access, payload }: Rewrite) {
  return (fixer: Fixer) => {
    const text = context.sourceCode.getText(asNode(payload));
    const value = payload['type'] === 'SequenceExpression' ? `(${text})` : text;
    const replaced = fixer.replaceTextRange(span(call), `${access.text}(${value})`);
    const { importAfter } = access;
    return importAfter === undefined
      ? [replaced]
      : [fixer.insertTextAfterRange(span(importAfter), `, ${access.text}`), replaced];
  };
}

function check(context: Context, reading: Reading, node: Node): void {
  const call = asRecord(node);
  if (!reading.isUnwrap(call['callee'])) return;
  const args = call['arguments'];
  const built = builtResult(Array.isArray(args) ? args[0] : undefined, reading.isErr);
  if (built === undefined) return;
  const report = { node, messageId: 'unwrapAsThrow' };
  const rewrite = rewriteOf(context, reading, call, built);
  if (rewrite === undefined) {
    context.report(report);
    return;
  }
  const fix = editsOf(context, call, rewrite);
  const isSafe = FIXED_KINDS.has(built.kind) || rewrite.payload['type'] === 'NewExpression';
  context.report(
    isSafe ? { ...report, fix } : { ...report, suggest: [{ messageId: 'callPanic', fix }] },
  );
}

export const noUnwrapAsThrowRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      fixable: 'code',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Report unwrap of a failed Result built in place; call panic instead.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let reading: Reading | undefined;
      return {
        Program(program: Node): void {
          reading = readFile(context, program);
        },
        CallExpression(node: Node): void {
          if (reading !== undefined) check(context, reading, node);
        },
      };
    },
  }),
);
