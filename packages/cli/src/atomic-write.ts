import type { Ports } from './ports.ts';

/** Replaces `path` through a temp file and a rename; the temp file is removed when a step fails. */
export async function writeAtomic(ports: Ports, path: string, content: string): Promise<void> {
  const temp = `${path}.be-tmp`;
  try {
    await ports.fs.writeText(temp, content);
    await ports.fs.rename(temp, path);
  } catch (cause) {
    await ports.fs.remove(temp).catch(() => undefined);
    throw cause;
  }
}
