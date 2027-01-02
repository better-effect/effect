import type { ValidCase } from '../harness.ts';

export const IMPORTS = "import { Effect, Request, RequestResolver } from 'effect';";
export const lines = (...rows: string[]): string => rows.join('\n');
export const file = (...rows: string[]): string => lines(IMPORTS, ...rows);

export const valid: ValidCase[] = [
  {
    name: '[MRS-22] [regression] another constructor is left to migrate-imports',
    code: file('const Users = RequestResolver.make(load);'),
  },
  {
    name: '[MRS-50] [regression] a RequestResolver of another module is left alone',
    code: lines(
      "import { RequestResolver } from './resolvers.ts';",
      'const Users = RequestResolver.makeBatched(load);',
    ),
  },
  {
    name: '[MRS-51] [regression] a nested var that hides the import is left alone',
    code: file(
      'function open() { var RequestResolver = local; RequestResolver.makeBatched(load); }',
    ),
  },
  {
    name: '[MRS-52] [regression] the words in a string and in a comment are left alone',
    code: file(
      "const text = 'RequestResolver.makeBatched(load)';",
      '/* Effect.request({ id }, Users) */',
    ),
  },
];
