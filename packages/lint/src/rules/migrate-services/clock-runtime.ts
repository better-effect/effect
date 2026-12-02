import type { SourceCode } from '@oxlint/plugins';
import { identifierName, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { enclosingFunction } from './edits.ts';
import type { Edit } from './edits.ts';

/** Name of the parameter that carries the run options of a runtime factory (T-1360). */
export const RUN_OPTIONS_NAME = 'runOptions';

/** The run options a runtime factory takes: the name its runs read them by and the edit that adds the parameter. */
export interface ClockRuntimePlan {
  readonly name: string;
  readonly edit: Edit;
}

/** Name the function `fn` is declared or bound under. */
function functionName(fn: NodeRecord): string | undefined {
  if (fn['type'] === 'FunctionDeclaration') return identifierName(fn['id']);
  const holder = parentOf(fn);
  return holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
    ? identifierName(holder['id'])
    : undefined;
}

/** The parameter name of an Identifier parameter, with or without a type annotation. */
function parameterName(param: unknown): string | undefined {
  return identifierName(param);
}

/**
 * Plan for the factory that holds `ManagedRuntime.make(<parameter>)` when the importer scan lists it as a clock
 * runtime export: an optional last parameter `runOptions: Parameters<typeof run>[2] = {}` the runs hand to `run`, so a
 * caller can pin the clock (a clock is a run option, never a dependency). Undefined for any other shape.
 */
export function clockRuntimePlan(
  sourceCode: SourceCode,
  make: NodeRecord,
  clockExports: ReadonlySet<string>,
): ClockRuntimePlan | undefined {
  const args = make['arguments'] as readonly NodeRecord[];
  const layer = identifierName(args[0]);
  const fn = enclosingFunction(make);
  const name = fn === undefined ? undefined : functionName(fn);
  if (layer === undefined || fn === undefined || name === undefined || !clockExports.has(name)) {
    return undefined;
  }
  const params = fn['params'] as readonly NodeRecord[];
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
