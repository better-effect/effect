import { statfsSync } from 'node:fs';
import { airlock, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { stateErrorOf } from '@better-effect/zf-model';

export function freeBytesOf(target: string): Op<number | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(() => {
    const read = settleSync(() => statfsSync(target));
    return read.kind === 'ok' ? read.value.bavail * read.value.bsize : undefined;
  });
}
