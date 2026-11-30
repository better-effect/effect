import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { localNameOf } from '../../kit/core-ops.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { callTypeArgs, identifierName } from '../migrate-services/edits.ts';
import { declarationOf } from './factory-deps.ts';
import { enclosingFunction } from './run-sync.ts';
import type { WrapperSpec } from './wrapper-spec.ts';

/** One text replacement of a fix. */
export interface Rewrite {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Type node kinds that bind more loosely than `&` (or `|`), so an appended operand needs parentheses around them. */
const LOOSE_TYPES: ReadonlySet<string> = new Set([
  'TSUnionType',
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

/** The `op(...)` call (with or without a spec) whose body is `fn`, or undefined. */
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

/** The type of the spec member `name` (`errors` or `deps`) of a type literal, or undefined. */
function memberType(literal: NodeRecord, name: string): NodeRecord | undefined {
  for (const member of literal['members'] as readonly NodeRecord[]) {
    const annotation = member['typeAnnotation'];
    const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
    if (identifierName(member['key']) === name && isRecord(type)) return type;
  }
  return undefined;
}

/** Edits that add `parts` to an existing member type, joined by `joiner`; parts it already holds are skipped. */
function extendMember(
  type: NodeRecord,
  parts: readonly string[],
  joiner: string,
  code: SourceCode,
): Rewrite[] {
  const existing = code.getText(asNode(type));
  const missing = parts.filter((part) => !existing.includes(part));
  if (missing.length === 0) return [];
  const [start, end] = rangeOf(type);
  const tail = `${joiner}${missing.join(joiner)}`;
  return LOOSE_TYPES.has(String(type['type']))
    ? [
        { range: [start, start], text: '(' },
        { range: [end, end], text: `)${tail}` },
      ]
    : [{ range: [end, end], text: tail }];
}

/** Edits for one spec member: extend it when present, else declare it right after the opening brace. */
function memberEdits(
  literal: NodeRecord,
  name: string,
  parts: readonly string[],
  code: SourceCode,
): Rewrite[] {
  const joiner = name === 'errors' ? ' | ' : ' & ';
  const type = memberType(literal, name);
  if (type !== undefined) return extendMember(type, parts, joiner, code);
  const open = rangeOf(literal)[0] + 1;
  return [{ range: [open, open], text: ` ${name}: ${parts.join(joiner)};` }];
}

/** True when every root is declared outside `fn` (or not in this file), so the spec of the op around `fn` can name it. */
function visibleOutside(roots: readonly NodeRecord[], fn: NodeRecord, code: SourceCode): boolean {
  const [from, to] = rangeOf(fn);
  return roots.every((root) => {
    const declaration = declarationOf(code, root, String(root['name']));
    if (declaration === undefined) return true;
    const [start] = rangeOf(declaration);
    return start < from || start >= to;
  });
}

/** True when `record` is the operand of a call of `use`, the local name that the body `fn` around it binds it to. */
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

/** The op around a `use(record)` and the spec roots, when its spec may name them; undefined otherwise. */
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

/**
 * Edits that make the op whose body uses the wrapper declare the wrapper's errors (after its own, with `|`) and its deps
 * (after its own, with `&`): an `op('name')` without a spec gets one. Nothing when the wrapper is not used directly in
 * an op body, when its spec is a named type, or when a type it names is declared inside that body (T-1372).
 */
export function enclosingSpecEdits(
  record: NodeRecord,
  spec: WrapperSpec,
  code: SourceCode,
): readonly Rewrite[] {
  const builder = enclosingOp(record, spec, code);
  if (builder === undefined) return [];
  const [literal, ...rest] = callTypeArgs(builder);
  if (literal === undefined) {
    const at = rangeOf(builder['callee'] as NodeRecord)[1];
    return [
      { range: [at, at], text: `<{ errors: ${spec.errors.join(' | ')}; deps: ${spec.deps} }>` },
    ];
  }
  if (literal['type'] !== 'TSTypeLiteral' || rest.length > 0) return [];
  return [
    ...memberEdits(literal, 'deps', [spec.deps], code),
    ...memberEdits(literal, 'errors', spec.errors, code),
  ];
}
