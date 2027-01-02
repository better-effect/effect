import { basename, dirname } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorCode, isRecord } from '@better-effect/kernel/guards';
import { toRelative } from '../codemod-rules.ts';
import { isLintFile } from '../project.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';

const LOOP_CODE = 'ELOOP';

const MISSING_CODE = 'ENOENT';

const DANGLING_MESSAGE =
  'Could not be analysed: this link points to a file that does not exist. Repair the link or remove it.';

const LOOP_MESSAGE =
  'Could not be analysed: this link is part of a symlink loop. Repair the link or remove it.';

export async function hasEntry(ports: Ports, target: string): Promise<boolean> {
  const { entryExists } = ports.fs;
  if (entryExists !== undefined) return entryExists(target);
  return (await ports.fs.list(dirname(target))).includes(basename(target));
}

export const reachableText = (ports: Ports, path: string): Op<string | undefined> =>
  op('reachableText')(async (ctx): Promise<string | undefined> => {
    const read = await ctx.use(
      settle(
        op('readReachable')(async () =>
          (await ports.fs.exists(path)) ? ports.fs.readText(path) : undefined,
        ),
      ),
    );
    if (read.kind === 'aborted') return panic(read.reason);
    if (read.kind === 'ok') return read.value;
    const cause = causeOf(read);
    const isNamedByLint =
      errorCode(cause) === LOOP_CODE && isLintFile(path) && (await hasEntry(ports, path));
    return isNamedByLint ? undefined : panic(cause);
  });

export async function unreadableLinkOf(
  cwd: string,
  ports: Ports,
  cause: unknown,
): Promise<CheckFinding | undefined> {
  const path = isRecord(cause) ? cause['path'] : undefined;
  if (typeof path !== 'string') return undefined;
  const code = errorCode(cause);
  const file = toRelative(cwd, path);
  if (code === LOOP_CODE) return { rule: 'CK-01', file, message: LOOP_MESSAGE };
  if (code === MISSING_CODE && (await hasEntry(ports, path))) {
    return { rule: 'CK-01', file, message: DANGLING_MESSAGE };
  }
  return undefined;
}
