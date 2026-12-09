import { existsSync } from 'node:fs';
import type { SyncResult } from '@better-effect/core';
import { CASING_ALLOW_FILE, CasingAllowError } from '../lint-api-casing-allow-error.ts';
import { readJsonFile as readJson } from './global-changes-io.ts';

export function readJsonFile(file: string): SyncResult<unknown, CasingAllowError> {
  return readJson(
    file,
    () => new CasingAllowError({ message: `${CASING_ALLOW_FILE} cannot be read as JSON` }),
  );
}

export function hasFile(file: string): boolean {
  return existsSync(file);
}
