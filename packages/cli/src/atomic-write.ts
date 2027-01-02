import { causeOf, cryptoIds, op, panic, provide, run, settle } from '@better-effect/core';
import type { IdSource, Op, Result } from '@better-effect/core';
import { removePath } from './path-removal.ts';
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

async function renamePath(fs: Fs, from: string, to: string): Promise<Result<void, never>> {
  return run(op('renamePath')(async () => fs.rename(from, to)));
}

const writeThenRename = (ports: Ports, path: string, content: string) =>
  op<{ deps: { ids: IdSource } }>('writeAtomic')(async (ctx): Promise<void> => {
    const { fs } = ports;
    const hasCreate = fs.createText !== undefined;
    const temp = `${path}${ATOMIC_TEMP_SUFFIX}${ctx.deps.ids.randomUUID()}`;
    const created = await ctx.use(
      settle(
        op('createTemporaryFile')(async () =>
          fs.createText === undefined ? fs.writeText(temp, content) : fs.createText(temp, content),
        ),
      ),
    );
    if (created.kind !== 'ok' && hasCreate) return panic(causeOf(created));
    const renamed = created.kind === 'ok' ? await renamePath(fs, temp, path) : created;
    if (renamed.kind === 'ok') return;
    const removed = await removePath({ fs }, temp);
    return panic(
      removed.kind === 'ok'
        ? causeOf(renamed)
        : incompleteFileError(temp, causeOf(renamed), causeOf(removed)),
    );
  });

export const writeAtomic = (ports: Ports, path: string, content: string): Op<void> =>
  provide(writeThenRename(ports, path, content), { ids: cryptoIds });
