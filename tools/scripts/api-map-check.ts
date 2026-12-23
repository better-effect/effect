import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ApiMapError } from './api-map-error.ts';
import { readBytes } from '@better-effect/tools-io/script-io';

export const REGENERATE_COMMAND = 'pnpm nx run tools:api-map';
export const PAGE_SUFFIX = '.md';

const committedPages = (dir: string): readonly string[] =>
  existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(PAGE_SUFFIX)) : [];

async function staleMessage(
  dir: string,
  label: string,
  name: string,
  expected: string | undefined,
  isCommitted: boolean,
): Promise<Result<string | undefined, ApiMapError>> {
  if (expected === undefined) return ok(`api-map: ${label} is not generated any more; delete it`);
  if (!isCommitted) return ok(`api-map: ${label} is missing; run ${REGENERATE_COMMAND}`);
  const bytes = await readBytes(path.join(dir, name), `api-map: ${label}`);
  if (bytes.kind === 'failure') return err(new ApiMapError({ message: bytes.error.message }));
  if (bytes.kind !== 'ok') return bytes;
  return ok(
    bytes.value.equals(Buffer.from(expected, 'utf8'))
      ? undefined
      : `api-map: ${label} is stale; run ${REGENERATE_COMMAND}`,
  );
}

export async function staleMessages(
  root: string,
  folder: string,
  pages: ReadonlyMap<string, string>,
): Promise<Result<readonly string[], ApiMapError>> {
  const dir = path.join(root, folder);
  const committed = new Set(committedPages(dir));
  const names = [...new Set([...pages.keys(), ...committed])].toSorted();
  const messages: string[] = [];
  for (const name of names) {
    const found = await staleMessage(
      dir,
      `${folder}/${name}`,
      name,
      pages.get(name),
      committed.has(name),
    );
    if (found.kind !== 'ok') return found;
    if (found.value !== undefined) messages.push(found.value);
  }
  return ok(messages);
}
