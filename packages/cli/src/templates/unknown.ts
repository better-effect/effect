import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

/** `airlocks/unknown.ts`: the failure an untyped site widens to, plus its explicit union (CK-06). */
export const unknownTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/unknown.ts',
  text: ({ importStyle }) =>
    [
      ...importLines(importStyle, [{ from: 'core', values: ['NamedError'] }]),
      '',
      '/** A value thrown or rejected by a library that no airlock classified; the original value is kept as `cause`. */',
      "export class UnknownFailure extends NamedError('UnknownFailure')<{ readonly cause: unknown }> {}",
      '',
      '/** Explicit failure union of this airlock. */',
      'export type UnknownAirlockError = UnknownFailure;',
      '',
    ].join('\n'),
});
