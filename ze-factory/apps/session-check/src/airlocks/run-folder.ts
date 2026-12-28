import { lstatSync } from 'node:fs';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import { stateErrorOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';

const MISSING = 'ENOENT';

export type Entry = 'file' | 'other' | 'missing';

export function entryOf(file: string): Op<Entry, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })((): Entry => {
    const seen = settleSync(() => lstatSync(file).isFile());
    if (seen.kind === 'ok') return seen.value ? 'file' : 'other';
    return errorCode(seen.defect) === MISSING ? 'missing' : panic(seen.defect);
  });
}
