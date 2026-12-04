import { randomUUID } from 'node:crypto';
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

/** Replaces `path` through a uniquely named temp file and a rename; the temp file is removed when a step fails. */
export async function writeAtomic(ports: Ports, path: string, content: string): Promise<void> {
  const { fs } = ports;
  const temp = `${path}${ATOMIC_TEMP_SUFFIX}${randomUUID()}`;
  let owned = fs.createText === undefined;
  try {
    if (fs.createText === undefined) {
      await fs.writeText(temp, content);
    } else {
      await fs.createText(temp, content);
      owned = true;
    }
    await fs.rename(temp, path);
  } catch (cause) {
    if (!owned) throw cause;
    try {
      await fs.remove(temp);
    } catch (removal) {
      throw incompleteFileError(temp, cause, removal);
    }
    throw cause;
  }
}
