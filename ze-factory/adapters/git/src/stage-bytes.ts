import { createHash } from 'node:crypto';

export function tokenOf(made: {
  readonly dev: number | bigint;
  readonly ino: number | bigint;
}): string {
  return `${String(made.dev)}:${String(made.ino)}`;
}

export function hashOf(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}
