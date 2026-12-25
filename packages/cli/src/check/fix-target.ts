import { causeOf, NamedError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import type { Ports } from '../ports.ts';

export class CheckFixError extends NamedError('CheckFixError')<{ readonly message: string }> {}

function missing(error: unknown): boolean {
  return errorCode(error) === 'ENOENT';
}

function inside(path: string): boolean {
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function missingFunction(values: Readonly<Record<string, unknown>>): string | undefined {
  for (const [name, value] of Object.entries(values)) {
    if (typeof value !== 'function') return name;
  }
  return undefined;
}

function invalidOptionalFunction(values: Readonly<Record<string, unknown>>): string | undefined {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && typeof value !== 'function') return name;
  }
  return undefined;
}

export function capturePorts(ports: Ports): Op<Ports> {
  return op('capturePorts')(async (): Promise<Ports> => {
    const captured = await attempt(() => {
      const fs = ports.fs;
      return {
        fs,
        readText: fs.readText,
        writeText: fs.writeText,
        exists: fs.exists,
        list: fs.list,
        rename: fs.rename,
        remove: fs.remove,
        realpath: fs.realpath,
        createText: fs.createText,
        entryExists: fs.entryExists,
        createDir: fs.createDir,
      };
    });
    if (captured.kind !== 'ok') {
      return panic(
        new CheckFixError({
          message: `check --fix could not read file system port: ${errorMessage(causeOf(captured))}`,
        }),
      );
    }
    const {
      fs,
      readText,
      writeText,
      exists,
      list,
      rename,
      remove,
      realpath,
      createText,
      entryExists,
      createDir,
    } = captured.value;
    const requiredMissing = missingFunction({
      readText,
      writeText,
      exists,
      list,
      rename,
      remove,
    });
    if (requiredMissing !== undefined)
      return panic(
        new CheckFixError({
          message: `check --fix needs a file system port with ${requiredMissing}`,
        }),
      );
    const optionalInvalid = invalidOptionalFunction({
      realpath,
      createText,
      entryExists,
      createDir,
    });
    if (optionalInvalid !== undefined)
      return panic(
        new CheckFixError({
          message: `check --fix needs a file system port with ${optionalInvalid}`,
        }),
      );
    if (typeof realpath !== 'function' || typeof createText !== 'function') {
      return panic(
        new CheckFixError({
          message: 'check --fix needs a file system port with realpath and createText',
        }),
      );
    }
    return {
      ...ports,
      fs: {
        readText: async (path) => readText.call(fs, path),
        writeText: async (path, text) => writeText.call(fs, path, text),
        exists: async (path) => exists.call(fs, path),
        list: async (path) => list.call(fs, path),
        rename: async (from, to) => rename.call(fs, from, to),
        remove: async (path) => remove.call(fs, path),
        realpath: async (path) => realpath.call(fs, path),
        createText: async (path, text) => createText.call(fs, path, text),
        ...(entryExists === undefined
          ? {}
          : { entryExists: async (path: string) => entryExists.call(fs, path) }),
        ...(createDir === undefined
          ? {}
          : { createDir: async (path: string) => createDir.call(fs, path) }),
      },
    };
  });
}

export const hasEntry = (ports: Ports, target: string): Op<boolean> =>
  op('hasEntry')(async (): Promise<boolean> => {
    if (ports.fs.entryExists !== undefined) return ports.fs.entryExists(target);
    const listed = await attempt(async () => ports.fs.list(dirname(target)));
    if (listed.kind === 'ok') return listed.value.includes(basename(target));
    if (missing(causeOf(listed))) return false;
    return panic(causeOf(listed));
  });

export const resolveTarget = (ports: Ports, file: string): Op<string> =>
  op('resolveTarget')(async (ctx): Promise<string> => {
    const realpath = ports.fs.realpath;
    if (realpath === undefined)
      return panic(
        new CheckFixError({ message: 'check --fix needs a file system port with realpath' }),
      );
    const direct = await attempt(async () => realpath(file));
    if (direct.kind === 'ok') return direct.value;
    if (!missing(causeOf(direct))) return panic(causeOf(direct));
    const folder = dirname(file);
    const parent = await attempt(async () => realpath(folder));
    if (parent.kind === 'ok') {
      if (await ctx.use(hasEntry(ports, file)))
        return panic(new CheckFixError({ message: `check --fix target already exists: ${file}` }));
      return join(parent.value, basename(file));
    }
    if (!missing(causeOf(parent))) return panic(causeOf(parent));
    if (await ctx.use(hasEntry(ports, folder)))
      return panic(
        new CheckFixError({
          message: `check --fix target folder is an unresolved entry: ${folder}`,
        }),
      );
    const above = dirname(folder);
    const resolvedAbove = await attempt(async () => realpath(above));
    if (resolvedAbove.kind !== 'ok') {
      if (missing(causeOf(resolvedAbove)))
        return panic(
          new CheckFixError({ message: `check --fix cannot resolve missing folder ${folder}` }),
        );
      return panic(causeOf(resolvedAbove));
    }
    return join(resolvedAbove.value, basename(folder), basename(file));
  });

export const ensureFolder = (ports: Ports, target: string): Op<void> =>
  op('ensureFolder')(async (ctx): Promise<void> => {
    const folder = dirname(target);
    const resolved = await ctx.use(resolveTarget(ports, target));
    let actual = await attempt(async () => ports.fs.realpath?.(folder));
    if (actual.kind !== 'ok' && missing(causeOf(actual))) {
      if (ports.fs.createDir === undefined)
        return panic(
          new CheckFixError({
            message: `check --fix needs a file system port with createDir to create ${folder}`,
          }),
        );
      const created = await attempt(async () => ports.fs.createDir?.(folder));
      if (created.kind !== 'ok')
        return panic(
          new CheckFixError({
            message: `check --fix could not create folder ${folder}: ${errorMessage(causeOf(created))}`,
          }),
        );
      actual = await attempt(async () => ports.fs.realpath?.(folder));
    }
    if (actual.kind !== 'ok' || actual.value !== dirname(resolved)) {
      return panic(
        new CheckFixError({
          message: `check --fix folder ${folder} resolves outside its checked location`,
        }),
      );
    }
  });

export function targetInside(root: string, target: string): boolean {
  return inside(relative(resolve(root), resolve(target)));
}
