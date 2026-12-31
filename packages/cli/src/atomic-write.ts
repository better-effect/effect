import { causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { randomUUID } from 'node:crypto';
import { attempt } from './airlocks/attempt.ts';
import type { Fs, Ports } from './ports.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const ATOMIC_TEMP_SUFFIX = '.be-tmp-';

export function incompleteFileError(
  path: string,
  cause: unknown,
  removal: unknown,
): AggregateError {
  return new AggregateError(
    [cause, removal],
    `${errorMessage(cause)}; the incomplete file ${path} could not be removed: ${errorMessage(removal)}; delete it by hand`,
  );
}

const tempFor = (path: string): string => `${path}${ATOMIC_TEMP_SUFFIX}${randomUUID()}`;

const writeViaTemp = (
  fs: Fs,
  path: string,
  create: (temp: string) => Promise<boolean>,
  exclusive: boolean,
): Op<boolean> =>
  op('writeViaTemp')(async (): Promise<boolean> => {
    const temp = tempFor(path);
    const created = await attempt(async () => create(temp));
    if (created.kind !== 'ok' && exclusive) return panic(causeOf(created));
    if (created.kind === 'ok' && !created.value) return false;
    const renamed =
      created.kind === 'ok' ? await attempt(async () => fs.rename(temp, path)) : created;
    if (renamed.kind === 'ok') return true;
    const removed = await attempt(async () => fs.remove(temp));
    return panic(
      removed.kind === 'ok'
        ? causeOf(renamed)
        : incompleteFileError(temp, causeOf(renamed), causeOf(removed)),
    );
  });

export const writeAtomic = (ports: Ports, path: string, content: string): Op<void> =>
  op('writeAtomic')(async (ctx): Promise<void> => {
    const { fs } = ports;
    const { createText } = fs;
    const create = async (temp: string): Promise<boolean> => {
      if (createText === undefined) await fs.writeText(temp, content);
      else await createText.call(fs, temp, content);
      return true;
    };
    await ctx.use(writeViaTemp(fs, path, create, createText !== undefined));
  });

export const replaceKeepingRights = (ports: Ports, path: string, content: string): Op<boolean> =>
  op('replaceKeepingRights')(async (ctx): Promise<boolean> => {
    const { fs } = ports;
    const { createTextLike } = fs;
    if (createTextLike === undefined) return false;
    const create = async (temp: string): Promise<boolean> =>
      createTextLike.call(fs, temp, content, path);
    return ctx.use(writeViaTemp(fs, path, create, true));
  });
