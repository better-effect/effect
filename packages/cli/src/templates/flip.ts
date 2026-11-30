import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

/** `src/migrated/flip.ts`: swaps the typed failure and the success value of an op. */
export const flipTemplate: Template = {
  path: 'src/migrated/flip.ts',
  text: ({ importStyle }) =>
    [
      ...importLines(importStyle, [
        { from: 'core', values: ['err', 'ok'], types: ['Op', 'RunContext', 'Result'] },
      ]),
      '',
      '/** Succeeds with the failure of `source` and fails with its success value; defects and aborts pass through. */',
      'export function flip<A, E, R>(source: Op<A, E, R>): Op<E, A, R> {',
      '  return async (deps: R, ctx?: RunContext): Promise<Result<E, A>> => {',
      '    const result = await source(deps, ctx);',
      '    return result.ok ? err(result.value) : ok(result.error);',
      '  };',
      '}',
      '',
    ].join('\n'),
};
