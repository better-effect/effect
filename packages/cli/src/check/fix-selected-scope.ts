import { causeOf, err, ok, op, panic, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { relative, resolve, sep } from 'node:path';
import type { Ports } from '../ports.ts';
import type { ProjectInfo } from '../types.ts';
import { NO_REALPATH_LINE, escapes, insideOf } from './fix-agent-scope.ts';

const UNKNOWN_CODE = 'unknown error';

const refusalOf = (
  project: ProjectInfo,
  ports: Ports,
  realpath: (path: string) => Promise<string>,
  argument: string,
) =>
  op('refusalOf')(async (ctx): Promise<string | undefined> => {
    const absolute = resolve(project.cwd, argument);
    if (escapes(relative(project.cwd, absolute))) {
      return `check --fix: ${argument} is outside the project; nothing was written`;
    }
    const probed = await ctx.use(settle(op('probeFile')(async () => ports.fs.exists(absolute))));
    if (probed.kind === 'aborted') return panic(probed.reason);
    if (probed.kind !== 'ok') {
      const code = errorCode(causeOf(probed)) ?? UNKNOWN_CODE;
      return `check --fix: ${argument} cannot be read (${code}); nothing was written`;
    }
    if (!probed.value) return `check --fix: ${argument} does not exist; nothing was written`;
    const inside = insideOf(await realpath(project.cwd), await realpath(absolute));
    return inside
      ? undefined
      : `check --fix: ${argument} resolves outside the project through a symbolic link; nothing was written`;
  });

export const selectedScope = (
  project: ProjectInfo,
  ports: Ports,
  files: readonly string[],
): Op<Result<readonly string[], string>> =>
  op('selectedScope')(async (ctx): Promise<Result<readonly string[], string>> => {
    if (files.length === 0) return ok([]);
    const { realpath } = ports.fs;
    if (realpath === undefined) return err(NO_REALPATH_LINE);
    for (const argument of files) {
      const line = await ctx.use(refusalOf(project, ports, realpath, argument));
      if (line !== undefined) return err(line);
    }
    const scope = files.map((argument) =>
      relative(project.cwd, resolve(project.cwd, argument)).split(sep).join('/'),
    );
    return ok(scope);
  });
