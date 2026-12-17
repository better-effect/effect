import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { CHANGESET_BIN } from '../constants.ts';
import type { VersionRunner } from '../constants.ts';
import { toError } from '../errors.ts';

export const runChangesetVersion: VersionRunner = (root) => {
  execFileSync(execPath, [path.join(root, CHANGESET_BIN), 'version'], {
    cwd: root,
    env: { ...env, CI: '1' },
    stdio: 'inherit',
  });
};

export function callRunner(run: VersionRunner, root: string): SyncResult<void, Error> {
  return airlockSync(() => {
    run(root);
  }, toError);
}
