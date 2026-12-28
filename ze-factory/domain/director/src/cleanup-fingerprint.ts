import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WorktreeEntry } from '@better-effect/zf-ports';

const GIT_FILES: readonly string[] = Object.freeze(['HEAD', 'index', 'run-id']);

export interface FingerprintInput {
  readonly modifiedAt: (dir: string, name: string) => Op<number | undefined, unknown>;
}

export function fingerprintOf(
  input: FingerprintInput,
  entry: WorktreeEntry,
  admin: string,
): Op<string | undefined> {
  return op('cleanup-fingerprint')(async (task) => {
    const marks: string[] = [];
    for (const name of GIT_FILES) {
      const read = await task.use(settle(input.modifiedAt(admin, name)));
      if (read.kind !== 'ok') return undefined;
      if (read.value === undefined && name === 'HEAD') return undefined;
      marks.push(read.value === undefined ? 'none' : String(read.value));
    }
    return [entry.head, entry.branch ?? '', ...marks].join('|');
  });
}
