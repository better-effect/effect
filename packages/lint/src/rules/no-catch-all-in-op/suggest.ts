import type { Fixer, SourceCode } from '@oxlint/plugins';
import { isRecord, rangeOf } from '../../kit/ast.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

export interface NarrowSuggestion {
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Edit | Edit[];
}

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
  const [blockStart] = rangeOf(block);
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
