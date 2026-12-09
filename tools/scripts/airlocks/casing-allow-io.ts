import { readFileSync } from 'node:fs';
import { err, ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { CASING_ALLOW_FILE, CasingAllowError } from '../lint-api-casing-allow-error.ts';

export function readJsonFile(file: string): Result<unknown, CasingAllowError> {
  const settled = settleSync((): unknown => JSON.parse(readFileSync(file, 'utf8')));
  return settled.kind === 'ok'
    ? ok(settled.value)
    : err(new CasingAllowError({ message: `${CASING_ALLOW_FILE} cannot be read as JSON` }));
}
