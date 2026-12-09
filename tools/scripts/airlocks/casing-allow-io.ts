import { readFileSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { CASING_ALLOW_FILE, CasingAllowError } from '../lint-api-casing-allow-error.ts';

export function readJsonFile(file: string): SyncResult<unknown, CasingAllowError> {
  return airlockSync(
    (): unknown => JSON.parse(readFileSync(file, 'utf8')),
    () => new CasingAllowError({ message: `${CASING_ALLOW_FILE} cannot be read as JSON` }),
  );
}
