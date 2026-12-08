import { randomUUID } from 'node:crypto';
import { attempt } from './airlocks/attempt.ts';
import { rethrow } from './airlocks/refuse.ts';
import type { Ports } from './ports.ts';

export const ATOMIC_TEMP_SUFFIX = '.be-tmp-';

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

export function incompleteFileError(
  path: string,
  cause: unknown,
  removal: unknown,
): AggregateError {
  return new AggregateError(
    [cause, removal],
    `${messageOf(cause)}; the incomplete file ${path} could not be removed: ${messageOf(removal)}; delete it by hand`,
  );
}

export async function writeAtomic(ports: Ports, path: string, content: string): Promise<void> {
  const { fs } = ports;
  const hasCreate = fs.createText !== undefined;
  const temp = `${path}${ATOMIC_TEMP_SUFFIX}${randomUUID()}`;
  const created = await attempt(async () =>
    fs.createText === undefined ? fs.writeText(temp, content) : fs.createText(temp, content),
  );
  if (!created.ok && hasCreate) return rethrow(created.error);
  const renamed = created.ok ? await attempt(async () => fs.rename(temp, path)) : created;
  if (renamed.ok) return;
  const removed = await attempt(async () => fs.remove(temp));
  return rethrow(
    removed.ok ? renamed.error : incompleteFileError(temp, renamed.error, removed.error),
  );
}
