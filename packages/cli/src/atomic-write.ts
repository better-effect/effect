import { causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { randomUUID } from 'node:crypto';
import { attempt } from './airlocks/attempt.ts';
import type { Ports } from './ports.ts';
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

export const writeAtomic = (ports: Ports, path: string, content: string): Op<void> =>
  op('writeAtomic')(async (): Promise<void> => {
    const { fs } = ports;
    const hasCreate = fs.createText !== undefined;
    const temp = `${path}${ATOMIC_TEMP_SUFFIX}${randomUUID()}`;
    const created = await attempt(async () =>
      fs.createText === undefined ? fs.writeText(temp, content) : fs.createText(temp, content),
    );
    if (created.kind !== 'ok' && hasCreate) return panic(causeOf(created));
    const renamed =
      created.kind === 'ok' ? await attempt(async () => fs.rename(temp, path)) : created;
    if (renamed.kind === 'ok') return;
    const removed = await attempt(async () => fs.remove(temp));
    return panic(
      removed.kind === 'ok'
        ? causeOf(renamed)
        : incompleteFileError(temp, causeOf(renamed), causeOf(removed)),
    );
  });
