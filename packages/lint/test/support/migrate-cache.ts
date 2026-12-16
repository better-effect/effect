export const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";

export const withHeader = (code: string): string => `${HEADER}${code}`;

export const lines = (...rows: string[]): string => rows.join('\n');

export const IMPORT_MEMO = "import { makeItemCache } from './lookup.ts';";

export const LISTED = [{ memoExports: ['makeItemCache'] }];

export const importedRead = withHeader(
  lines(
    IMPORT_MEMO,
    'const program = Effect.gen(function* () {',
    '  const cache = yield* makeItemCache;',
    "  return yield* cache('a');",
    '});',
  ),
);
