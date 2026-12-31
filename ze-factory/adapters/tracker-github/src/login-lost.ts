import { TrackerError } from '@better-effect/zf-model';

export function loginLost(why: string): TrackerError {
  return new TrackerError({
    message: `no GitHub token: ${why}`,
    class: 'credentials-lost',
    status: undefined,
    write: false,
  });
}
