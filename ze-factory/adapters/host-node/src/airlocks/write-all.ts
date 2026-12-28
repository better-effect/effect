import { writeSync } from 'node:fs';
import { panic, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';

const FULL_PIPE = 'EAGAIN';
const PAUSE_MS = 5;

export type WriteSome = (fd: number, bytes: Uint8Array, at: number) => number;

export function writeAll(
  fd: number,
  bytes: Uint8Array,
  writeSome: WriteSome = writeSync,
): Result<undefined, never> {
  return settleSync(() => {
    let at = 0;
    while (at < bytes.length) {
      const from = at;
      const wrote = settleSync(() => writeSome(fd, bytes, from));
      if (wrote.kind === 'ok') at += wrote.value;
      else if (errorCode(wrote.defect) !== FULL_PIPE) return panic(wrote.defect);
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
    }
    return undefined;
  });
}
