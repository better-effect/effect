import process from 'node:process';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { processError } from '../process-info.ts';
import type { ProcessError } from '../process-info.ts';

export function workingDirectory(): SyncResult<string, ProcessError> {
  return airlockSync(
    () => process.cwd(),
    (thrown) => processError('cwd', thrown),
  );
}

export function writeStderr(text: string): SyncResult<void, ProcessError> {
  return airlockSync(
    () => {
      process.stderr.write(text);
    },
    (thrown) => processError('stderr write', thrown),
  );
}
