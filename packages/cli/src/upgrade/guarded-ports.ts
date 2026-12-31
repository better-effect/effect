import { dirname, resolve, sep } from 'node:path';
import { causeOf, NamedError, op, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath } from '../node-support.ts';
import type { Exec, Fs, Git, Ports } from '../ports.ts';

export const PLAN_HEAD_SHA = '0000000000000000000000000000000000000000';

export class PlanRefusalError extends NamedError('PlanRefusalError')<{
  readonly message: string;
  readonly target: string;
}> {}

export interface Containment {
  readonly realpath: (path: string) => Promise<string>;
  readonly entryExists: (path: string) => Promise<boolean>;
}

export function unconfirmed(target: string): never {
  return panic(
    new PlanRefusalError({ message: `plan: cannot confirm containment: ${target}`, target }),
  );
}

function lacking(member: string): never {
  return panic(
    new PlanRefusalError({
      message: `plan: cannot confirm containment: the file system has no ${member}`,
      target: member,
    }),
  );
}

export function containmentOf(fs: Fs): Containment {
  const { realpath, entryExists } = fs;
  if (realpath === undefined) return lacking('realpath');
  if (entryExists === undefined) return lacking('entryExists');
  return {
    realpath: async (path) => realpath.call(fs, path),
    entryExists: async (path) => entryExists.call(fs, path),
  };
}

export function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}${sep}`);
}

function nearestReal(path: string, containment: Containment): Op<string | undefined> {
  return op('nearest-real')(async (ctx) => {
    const real = await attempt(async () => containment.realpath(path));
    if (real.kind === 'ok') return real.value;
    const parent = dirname(path);
    if (!isMissingPath(causeOf(real)) || parent === path) return undefined;
    const entry = await attempt(async () => containment.entryExists(path));
    return entry.kind === 'ok' && !entry.value
      ? ctx.use(nearestReal(parent, containment))
      : undefined;
  });
}

function containedPath(path: string, realRoot: string, containment: Containment): Op<string> {
  return op('contained-path')(async (ctx) => {
    const target = resolve(path);
    const real = await ctx.use(nearestReal(target, containment));
    if (real === undefined) return unconfirmed(target);
    return isInside(real, realRoot)
      ? target
      : panic(
          new PlanRefusalError({
            message: `plan: refused to write outside the copy: ${target}`,
            target,
          }),
        );
  });
}

async function containedIn(
  path: string,
  realRoot: string,
  containment: Containment,
): Promise<string> {
  const contained = await run(containedPath(path, realRoot, containment));
  return contained.kind === 'ok' ? contained.value : panic(causeOf(contained));
}

function guardedFs(realRoot: string, fs: Fs, containment: Containment): Fs {
  const inCopy = async (path: string): Promise<string> => containedIn(path, realRoot, containment);
  const { createText, createTextLike, createDir, link } = fs;
  return {
    readText: async (path) => fs.readText(path),
    exists: async (path) => fs.exists(path),
    list: async (dir) => fs.list(dir),
    realpath: containment.realpath,
    entryExists: containment.entryExists,
    writeText: async (path, content) => fs.writeText(await inCopy(path), content),
    remove: async (path) => fs.remove(await inCopy(path)),
    rename: async (from, to) => {
      const source = await inCopy(from);
      const destination = await inCopy(to);
      await fs.rename(source, destination);
    },
    createText:
      createText === undefined
        ? undefined
        : async (path, content) => createText.call(fs, await inCopy(path), content),
    createTextLike:
      createTextLike === undefined
        ? undefined
        : async (path, content, model) =>
            createTextLike.call(fs, await inCopy(path), content, model),
    createDir:
      createDir === undefined ? undefined : async (path) => createDir.call(fs, await inCopy(path)),
    link:
      link === undefined
        ? undefined
        : async (target, path) => link.call(fs, target, await inCopy(path)),
  };
}

const refusingExec: Exec = Object.freeze<Exec>({
  run: async (command) =>
    Promise.reject(
      new PlanRefusalError({ message: `plan: refused to start ${command}`, target: command }),
    ),
});

const cleanGit: Git = Object.freeze<Git>({
  isClean: async () => Promise.resolve(true),
  headSha: async () => Promise.resolve(PLAN_HEAD_SHA),
});

export function guardedPorts(realRoot: string, ports: Ports, containment: Containment): Ports {
  return {
    exec: refusingExec,
    fs: guardedFs(realRoot, ports.fs, containment),
    git: cleanGit,
    env: ports.env,
  };
}
