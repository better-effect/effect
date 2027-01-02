import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';

export function compileRegExp(source: string): SyncResult<RegExp, SyntaxError> {
  return airlockSync(
    () => new RegExp(source, 'u'),
    (thrown) => (thrown instanceof SyntaxError ? thrown : undefined),
  );
}
