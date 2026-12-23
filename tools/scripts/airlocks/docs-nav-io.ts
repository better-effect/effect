import { writeFileSync } from 'node:fs';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export function writeTextSync(
  file: string,
  contents: string,
  label: string,
): SyncResult<void, ScriptIoError> {
  return airlockSync(
    () => {
      writeFileSync(file, contents);
    },
    (thrown) =>
      new ScriptIoError({
        message: `${label} cannot be written: ${errorMessage(thrown)}`,
        code: errorCode(thrown),
      }),
  );
}
