import { causeOf, NamedError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import type { Ports } from '../ports.ts';

export class CheckFixError extends NamedError('CheckFixError')<{ readonly message: string }> {}

type Realpath = NonNullable<Ports['fs']['realpath']>;

function missing(error: unknown): boolean {
  return errorCode(error) === 'ENOENT';
}

function inside(path: string): boolean {
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export function capturePorts(ports: Ports): Op<Ports> {
  return op('capturePorts')(async (): Promise<Ports> => {
    let fs: Ports['fs'];
    let readText: Ports['fs']['readText'];
    let writeText: Ports['fs']['writeText'];
    let exists: Ports['fs']['exists'];
    let list: Ports['fs']['list'];
    let rename: Ports['fs']['rename'];
    let remove: Ports['fs']['remove'];
    let realpath: Ports['fs']['realpath'];
    let createText: Ports['fs']['createText'];
    let entryExists: Ports['fs']['entryExists'];
    let createDir: Ports['fs']['createDir'];
    try {
      fs = ports.fs;
      readText = fs.readText;
      writeText = fs.writeText;
      exists = fs.exists;
      list = fs.list;
      rename = fs.rename;
      remove = fs.remove;
      realpath = fs.realpath;
      createText = fs.createText;
      entryExists = fs.entryExists;
      createDir = fs.createDir;
    } catch (cause) {
      return panic(
        new CheckFixError({
          message: `check --fix could not read file system port: ${errorMessage(cause)}`,
        }),
      );
    }
    for (const [name, value] of Object.entries({
      readText,
      writeText,
      exists,
      list,
      rename,
      remove,
    })) {
      if (typeof value !== 'function')
        return panic(
          new CheckFixError({ message: `check --fix needs a file system port with ${name}` }),
        );
    }
    for (const [name, value] of Object.entries({ realpath, createText, entryExists, createDir })) {
      if (value !== undefined && typeof value !== 'function')
        return panic(
          new CheckFixError({ message: `check --fix needs a file system port with ${name}` }),
        );
    }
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
        readText: (path) => readText.call(fs, path),
        writeText: (path, text) => writeText.call(fs, path, text),
        exists: (path) => exists.call(fs, path),
        list: (path) => list.call(fs, path),
        rename: (from, to) => rename.call(fs, from, to),
        remove: (path) => remove.call(fs, path),
        realpath: (path) => realpath.call(fs, path),
        createText: (path, text) => createText.call(fs, path, text),
        ...(entryExists === undefined
          ? {}
          : { entryExists: (path: string) => entryExists.call(fs, path) }),
        ...(createDir === undefined
          ? {}
          : { createDir: (path: string) => createDir.call(fs, path) }),
      },
    };
  });
}

export async function hasEntry(ports: Ports, target: string): Promise<boolean> {
  if (ports.fs.entryExists !== undefined) return ports.fs.entryExists(target);
  try {
    return (await ports.fs.list(dirname(target))).includes(basename(target));
  } catch (cause) {
    if (missing(cause)) return false;
    throw cause;
  }
}

export const resolveTarget = (ports: Ports, file: string): Op<string> =>
  op('resolveTarget')(async (): Promise<string> => {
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
      if (await hasEntry(ports, file))
        return panic(new CheckFixError({ message: `check --fix target already exists: ${file}` }));
      return join(parent.value, basename(file));
    }
    if (!missing(causeOf(parent))) return panic(causeOf(parent));
    if (await hasEntry(ports, folder))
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
