import type { Fixer, SourceCode } from '@oxlint/plugins';
import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Edit } from '../../kit/edits.ts';

/** One suggestion of the rule: a message id and the fix that applies it. */
export interface NarrowSuggestion {
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Edit | Edit[];
}

/**
 * The suggestion that narrows a catch-all by `name`: a first line `if (!(e instanceof Error && e.name === 'Error')) throw e;`
 * in the handler block. `param` is the identifier parameter, or undefined for a bare `catch {` (a `(error)` is added after
 * the keyword; only a clause can lack a parameter). Undefined when the handler has no block or the parameter is not an identifier.
 */
export function narrowByName(
  sourceCode: SourceCode,
  handler: { readonly block: unknown; readonly param: unknown; readonly keyword?: number },
): NarrowSuggestion | undefined {
  const { block, param, keyword } = handler;
  if (!isRecord(block) || block['type'] !== 'BlockStatement' || !Array.isArray(block['body'])) {
    return undefined;
  }
  const first: unknown = block['body'][0];
  if (!isRecord(first)) return undefined;
  const bare = param === undefined;
  if (bare ? keyword === undefined : !isRecord(param) || param['type'] !== 'Identifier') {
    return undefined;
  }
  const name = isRecord(param) ? String(param['name']) : 'error';
  const [blockStart] = rangeOf(block as NodeRecord);
  const [firstStart] = rangeOf(first);
  const between = sourceCode.text.slice(blockStart + 1, firstStart);
  const check = `if (!(${name} instanceof Error && ${name}.name === 'Error')) throw ${name};`;
  const lineBreak = between.lastIndexOf('\n');
  const insertion = lineBreak < 0 ? `${check} ` : `${check}\n${between.slice(lineBreak + 1)}`;
  return {
    messageId: 'narrowByName',
    fix: (fixer) => {
      const edit = fixer.insertTextBeforeRange([firstStart, firstStart], insertion);
      return keyword === undefined
        ? edit
        : [fixer.insertTextAfterRange([keyword, keyword + 'catch'.length], ' (error)'), edit];
    },
  };
}
