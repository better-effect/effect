import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';

const GIT_FILES: readonly string[] = Object.freeze(['HEAD', 'index', 'run-id']);

export interface FingerprintInput {
  readonly git: GitPort;
  readonly modifiedAt: (dir: string, name: string) => Op<number | undefined, unknown>;
}

export function fingerprintOf(
  input: FingerprintInput,
  entry: WorktreeEntry,
): Op<string | undefined> {
  return op('cleanup-fingerprint')(async (task) => {
    const admin = await task.use(settle(input.git.adminDir(entry.path)));
    if (admin.kind !== 'ok' || admin.value === undefined) return undefined;
    const marks: string[] = [];
    for (const name of GIT_FILES) {
      const read = await task.use(settle(input.modifiedAt(admin.value, name)));
      if (read.kind !== 'ok') return undefined;
      if (read.value === undefined && name === 'HEAD') return undefined;
      marks.push(read.value === undefined ? 'none' : String(read.value));
    }
    return [entry.head, entry.branch ?? '', ...marks].join('|');
  });
}
