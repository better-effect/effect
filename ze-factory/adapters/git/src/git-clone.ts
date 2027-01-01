import path from 'node:path';
import { map } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { Command, Environment, GitTimes } from '@better-effect/zf-model';
import { checkedOf, hardenedRaw, rawOf, trimmed } from './git-call.ts';
import type { GitNetwork } from './git-network.ts';
import type { Exec } from '@better-effect/zf-ports';

export interface GitInput {
  readonly mainClone: string;
  readonly exec: Exec;
  readonly network?: GitNetwork;
  readonly defaultBranch?: string;
  readonly env?: Environment;
  readonly command?: Command;
  readonly lsof?: Command;
  readonly ps?: Command;
  readonly times?: GitTimes;
}

export function mainCloneOf(input: {
  readonly cwd: string;
  readonly exec: Exec;
  readonly command?: Command;
  readonly env?: Environment;
}): Op<string, GitError> {
  const out = checkedOf(hardenedRaw(rawOf(input.exec, input.command ?? ['git']), input.env ?? {}));
  return map(
    out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd: input.cwd }),
    (common) => path.dirname(trimmed(common)),
  );
}
