import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { localNameOf } from '../../kit/core-ops.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { specMemberEdits, typeArgsOf } from '../../kit/op-spec.ts';
import { declarationOf } from './factory-deps.ts';
import { enclosingFunction } from './run-sync.ts';
import type { WrapperSpec } from './wrapper-spec.ts';
import { childOf } from '../../kit/node-guards.ts';

export interface Rewrite {
  readonly range: readonly [number, number];
  readonly text: string;
}

function opCallOf(fn: NodeRecord): NodeRecord | undefined {
  const call = parentOf(fn);
  const args = call?.['arguments'];
  const builder = call?.['callee'];
  if (call?.['type'] !== 'CallExpression' || !Array.isArray(args) || args[0] !== fn) {
    return undefined;
  }
  return isRecord(builder) &&
    builder['type'] === 'CallExpression' &&
    isEmitted(identifierName(builder['callee']), 'op')
    ? builder
    : undefined;
}

function visibleOutside(roots: readonly NodeRecord[], fn: NodeRecord, code: SourceCode): boolean {
  const [from, to] = rangeOf(fn);
  return roots.every((root) => {
    const declaration = declarationOf(code, root, String(root['name']));
    if (declaration === undefined) return true;
    const [start] = rangeOf(declaration);
    return start < from || start >= to;
  });
}

function isUseOperand(record: NodeRecord, fn: NodeRecord | undefined): boolean {
  const parent = parentOf(record);
  const args = parent?.['arguments'];
  return (
    parent?.['type'] === 'CallExpression' &&
    identifierName(parent['callee']) === localNameOf(fn, 'use') &&
    Array.isArray(args) &&
    args[0] === record
  );
}

function enclosingOp(
  record: NodeRecord,
  spec: WrapperSpec,
  code: SourceCode,
): NodeRecord | undefined {
  const around = enclosingFunction(record);
  const fn = isUseOperand(record, around) ? around : undefined;
  const builder = fn === undefined ? undefined : opCallOf(fn);
  if (fn === undefined || builder === undefined || spec.roots === undefined) return undefined;
  return visibleOutside(spec.roots, fn, code) ? builder : undefined;
}

export function enclosingSpecEdits(
  record: NodeRecord,
  spec: WrapperSpec,
  code: SourceCode,
): readonly Rewrite[] {
  const builder = enclosingOp(record, spec, code);
  if (builder === undefined) return [];
  const [literal, ...rest] = typeArgsOf(builder);
  if (literal === undefined) {
    const callee = childOf(builder, 'callee');
    if (callee === undefined) return [];
    const at = rangeOf(callee)[1];
    return [
      { range: [at, at], text: `<{ errors: ${spec.errors.join(' | ')}; deps: ${spec.deps} }>` },
    ];
  }
  if (literal['type'] !== 'TSTypeLiteral' || rest.length > 0) return [];
  return [
    ...specMemberEdits(literal, 'deps', [spec.deps], code),
    ...specMemberEdits(literal, 'errors', spec.errors, code),
  ];
}
