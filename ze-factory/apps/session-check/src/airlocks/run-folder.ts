import { linkSync, lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import { stateErrorOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';

const PRIVATE_FILE = 0o600;
const MISSING = 'ENOENT';
const TAKEN = 'EEXIST';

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

export function readIfThere(file: string): Op<string | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const read = settleSync(() => readFileSync(file, 'utf8'));
    if (read.kind === 'ok') return read.value;
    return errorCode(read.defect) === MISSING ? undefined : panic(read.defect);
  });
}

export function createWhole(file: string, text: string, pid: number): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.tmp-${String(pid)}`);
    writeFileSync(temp, text, { mode: PRIVATE_FILE, flag: 'wx' });
    const linked = settleSync(() => {
      linkSync(temp, file);
    });
    rmSync(temp, { force: true });
    if (linked.kind === 'ok') return true;
    return errorCode(linked.defect) === TAKEN ? false : panic(linked.defect);
  });
}
