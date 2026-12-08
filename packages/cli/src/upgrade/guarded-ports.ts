import { dirname, resolve, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath } from '../airlocks/node.ts';
import { refuse } from '../airlocks/refuse.ts';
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
  return refuse(
    new PlanRefusalError({ message: `plan: cannot confirm containment: ${target}`, target }),
  );
}

function lacking(member: string): never {
  return refuse(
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

async function nearestReal(path: string, containment: Containment): Promise<string | undefined> {
  const real = await attempt(async () => containment.realpath(path));
  if (real.ok) return real.value;
  const parent = dirname(path);
  if (!isMissingPath(real.error) || parent === path) return undefined;
  const entry = await attempt(async () => containment.entryExists(path));
  return entry.ok && !entry.value ? nearestReal(parent, containment) : undefined;
}

async function containedPath(
  path: string,
  realRoot: string,
  containment: Containment,
): Promise<string> {
  const target = resolve(path);
  const real = await nearestReal(target, containment);
  if (real === undefined) return unconfirmed(target);
  return isInside(real, realRoot)
    ? target
    : refuse(
        new PlanRefusalError({
          message: `plan: refused to write outside the copy: ${target}`,
          target,
        }),
      );
}

function guardedFs(realRoot: string, fs: Fs, containment: Containment): Fs {
  const inCopy = async (path: string): Promise<string> =>
    containedPath(path, realRoot, containment);
  const { createText, createDir, link } = fs;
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
    clock: ports.clock,
    env: ports.env,
  };
}
