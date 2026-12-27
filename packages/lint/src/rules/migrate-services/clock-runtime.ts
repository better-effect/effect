import type { SourceCode } from '@oxlint/plugins';
import { boundNameOf, identifierName, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { enclosingFunction } from './edits.ts';
import type { Edit } from './edits.ts';

export const RUN_OPTIONS_NAME = 'runOptions';

export interface ClockRuntimePlan {
  readonly name: string;
  readonly edit: Edit;
}

function parameterName(param: unknown): string | undefined {
  return identifierName(param);
}

export function clockRuntimePlan(
  sourceCode: SourceCode,
  make: NodeRecord,
  clockExports: ReadonlySet<string>,
): ClockRuntimePlan | undefined {
  const args = nodesOf(make['arguments']);
  const layer = identifierName(args[0]);
  const fn = enclosingFunction(make);
  const name = fn === undefined ? undefined : boundNameOf(fn);
  if (layer === undefined || fn === undefined || name === undefined || !clockExports.has(name)) {
    return undefined;
  }
  const params = nodesOf(fn['params']);
  const last = params.at(-1);
  if (last === undefined || !params.some((param) => parameterName(param) === layer)) {
    return undefined;
  }
  if (new RegExp(`\\b${RUN_OPTIONS_NAME}\\b`).test(sourceCode.text)) return undefined;
  const run = emittedName(sourceCode, 'run');
  const end = rangeOf(last)[1];
  return {
    name: RUN_OPTIONS_NAME,
    edit: {
      range: [end, end],
      text: `, ${RUN_OPTIONS_NAME}: Parameters<typeof ${run}>[2] = {}`,
    },
  };
}
