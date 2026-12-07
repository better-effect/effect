import { readFileSync } from 'node:fs';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ApiMapError } from '../api-map-error.ts';

export const INVALID_JSON_MESSAGE = 'invalid tracking.json: not valid JSON';

function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return 'code' in error && typeof error.code === 'string' ? error.code : error.message;
}

const failing = (message: (thrown: unknown) => string): Airlock<ApiMapError> =>
  airlock({
    classify: (thrown) => new ApiMapError({ message: message(thrown) }),
    retryOnError: false,
  });

export async function readBytes(file: string, label: string): Promise<Result<Buffer, ApiMapError>> {
  const read = failing((thrown) => `api-map: ${label} cannot be read: ${reasonOf(thrown)}`);
  return run(read(() => readFileSync(file)));
}

export async function parseJson(text: string): Promise<Result<unknown, ApiMapError>> {
  const parse = failing(() => INVALID_JSON_MESSAGE);
  return run(parse((): unknown => JSON.parse(text)));
}
