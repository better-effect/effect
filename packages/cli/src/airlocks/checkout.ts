import {
  constants,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readlink,
  realpath,
  stat,
  symlink,
} from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { NamedError, causeOf, op, panic, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { insideOf } from '../check/fix-agent-scope.ts';
import { entryExistsOp } from './node.ts';

class CheckoutInputError extends NamedError('CheckoutInputError')<{ readonly message: string }> {}

const UNUSABLE_CODES: readonly string[] = Object.freeze([
  'ENOENT',
  'ENOTDIR',
  'ELOOP',
  'EACCES',
  'EPERM',
]);

export async function copyIgnored(
  live: string,
  candidate: string,
  names: readonly string[],
  signal: AbortSignal,
): Promise<Result<void, unknown>> {
  async function copyNames(): Promise<void> {
    const liveRoot = await realpath(live);
    const candidateRoot = await realpath(candidate);

    function refuse(path: string): never {
      return panic(new CheckoutInputError({ message: `cannot safely copy ignored input ${path}` }));
    }

    function isUnusable(thrown: unknown): boolean {
      const code = errorCode(thrown);
      return code !== undefined && UNUSABLE_CODES.includes(code);
    }

    async function tolerate(call: () => Promise<void>): Promise<void> {
      const done = await run(op('copyStep')(call), {}, { signal });
      if (done.kind === 'aborted') return panic(done.reason);
      if (done.kind !== 'ok' && !isUnusable(causeOf(done))) return panic(causeOf(done));
    }

    async function present(path: string): Promise<boolean> {
      const found = await run(entryExistsOp(path), {}, { signal });
      return found.kind === 'ok' ? found.value : panic(causeOf(found));
    }

    async function ensureParents(dir: string): Promise<void> {
      if (dir === candidateRoot) return;
      if (!insideOf(candidateRoot, dir)) return refuse(dir);
      await ensureParents(dirname(dir));
      if (!(await present(dir))) await mkdir(dir);
      if (!(await lstat(dir)).isDirectory()) return refuse(dir);
    }

    async function copyLink(source: string, destination: string): Promise<void> {
      const found = await run(
        op('linkTarget')(async () => realpath(source)),
        {},
        { signal },
      );
      if (found.kind === 'aborted') return panic(found.reason);
      if (found.kind !== 'ok') {
        if (!isUnusable(causeOf(found))) return panic(causeOf(found));
        return symlink(await readlink(source), destination);
      }
      const target = found.value;
      const local = insideOf(liveRoot, target)
        ? join(candidateRoot, relative(liveRoot, target))
        : target;
      const kind = (await stat(target)).isDirectory() ? 'dir' : 'file';
      await symlink(local, destination, kind);
    }

    async function mirror(source: string, destination: string): Promise<void> {
      signal.throwIfAborted();
      await tolerate(async () => {
        const entry = await lstat(source);
        const exists = await present(destination);
        if (entry.isDirectory()) {
          if (!exists) await mkdir(destination);
          if (!(await lstat(destination)).isDirectory()) return;
          for (const child of await readdir(source)) {
            if (child.toLowerCase() === '.git') continue;
            await mirror(join(source, child), join(destination, child));
          }
          return;
        }
        if (exists) return;
        if (entry.isSymbolicLink()) return copyLink(source, destination);
        if (!entry.isFile()) return;
        await copyFile(source, destination, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
      });
    }

    async function copyEntry(name: string): Promise<void> {
      const source = resolve(liveRoot, name);
      const destination = resolve(candidateRoot, name);
      if (name.split(/[\\/]/u).some((part) => part === '..' || part.toLowerCase() === '.git')) {
        return refuse(name);
      }
      if (!insideOf(liveRoot, source) || source === liveRoot) return refuse(name);
      if (!insideOf(candidateRoot, destination) || destination === candidateRoot) {
        return refuse(name);
      }
      await tolerate(async () => {
        if ((await realpath(dirname(source))) !== dirname(source)) return refuse(name);
        await ensureParents(dirname(destination));
        await mirror(source, destination);
      });
    }

    for (const name of names) await copyEntry(name);
  }

  return run(op('copyIgnored')(copyNames), {}, { signal });
}
