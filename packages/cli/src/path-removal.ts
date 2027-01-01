import { op, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { Fs } from './ports.ts';

export async function removePath(
  host: { readonly fs: Pick<Fs, 'remove'> },
  path: string,
): Promise<Result<void, never>> {
  return run(op('removePath')(async () => host.fs.remove(path)));
}
