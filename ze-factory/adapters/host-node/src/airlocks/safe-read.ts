import path from 'node:path';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { stateErrorOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { SafeRead } from '@better-effect/zf-ports';
import { safeReadOf } from '../safe-read.ts';

export function readSafeFile(
  dir: string,
  name: string,
  maxBytes: number,
): Op<SafeRead, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(path.join(dir, name), thrown),
    retryOnError: false,
  })(() => safeReadOf(dir, name, maxBytes));
}
