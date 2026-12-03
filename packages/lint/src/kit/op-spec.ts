import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import type { Edit } from './edits.ts';

/** Type node kinds that bind more loosely than `&` (or `|`), so an appended operand needs parentheses around them. */
const LOOSE_TYPES: ReadonlySet<string> = new Set([
  'TSUnionType',
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

/** Type arguments of a call or of a type reference, under typescript-eslint (`typeArguments`) or older naming (`typeParameters`). */
export function typeArgsOf(node: NodeRecord): readonly NodeRecord[] {
  for (const key of ['typeArguments', 'typeParameters']) {
    const holder = node[key];
    if (isRecord(holder) && Array.isArray(holder['params'])) {
      return (holder['params'] as readonly unknown[]).filter(isRecord);
    }
  }
  return [];
}

/** Edits that insert `text` right after the opening brace of a type literal. */
export function memberInsertEdits(literal: NodeRecord, text: string): Edit[] {
  const open = rangeOf(literal)[0] + 1;
  return [{ range: [open, open], text }];
}

/** Edits that append `tail` to a member type, putting the old type in parentheses when `wrap` is set. */
export function memberAppendEdits(type: NodeRecord, tail: string, wrap: boolean): Edit[] {
  const [start, end] = rangeOf(type);
  return wrap
    ? [
        { range: [start, start], text: '(' },
        { range: [end, end], text: `)${tail}` },
      ]
    : [{ range: [end, end], text: tail }];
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

/**
 * Edits that make the spec member `name` of a type literal hold every one of `parts`: extend it when present (parts its
 * text already contains are skipped), else declare it right after the opening brace. `errors` parts join with `|`,
 * every other member with `&`.
 */
export function specMemberEdits(
  literal: NodeRecord,
  name: string,
  parts: readonly string[],
  code: SourceCode,
): Edit[] {
  const joiner = name === 'errors' ? ' | ' : ' & ';
  const type = memberType(literal, name);
  if (type === undefined) {
    return memberInsertEdits(literal, ` ${name}: ${parts.join(joiner)};`);
  }
  const existing = code.getText(asNode(type));
  const missing = parts.filter((part) => !existing.includes(part));
  if (missing.length === 0) return [];
  return memberAppendEdits(
    type,
    `${joiner}${missing.join(joiner)}`,
    LOOSE_TYPES.has(String(type['type'])),
  );
}
