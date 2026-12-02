import type { SourceCode } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';
import type { Edit } from './edits.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Type arguments of a call or of a type reference, in source order, under either host spelling. */
export const typeArgsOf: (node: NodeRecord) => readonly NodeRecord[] = notImplemented;

/** Edits that insert `text` right after the opening brace of a type literal. */
export const memberInsertEdits: (literal: NodeRecord, text: string) => Edit[] = notImplemented;

/** Edits that append `tail` to a member type, putting the old type in parentheses when `wrap` is set. */
export const memberAppendEdits: (type: NodeRecord, tail: string, wrap: boolean) => Edit[] =
  notImplemented;

/** Edits that make the spec member `name` of a type literal hold every one of `parts`. */
export const specMemberEdits: (
  literal: NodeRecord,
  name: string,
  parts: readonly string[],
  code: SourceCode,
) => Edit[] = notImplemented;
