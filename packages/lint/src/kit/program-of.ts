import type { Context } from '@oxlint/plugins';
import { isRecord } from './ast.ts';

export function programOf(context: Context): object | undefined {
  const parserServices = context.sourceCode.parserServices;
  if (!isRecord(parserServices)) return undefined;
  const program = parserServices['program'];
  return isRecord(program) ? program : undefined;
}
