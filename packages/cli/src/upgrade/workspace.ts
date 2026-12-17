import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { causeOf, NamedError, op, panic } from '@better-effect/core';
import type { Op, RunOptions } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath, isNotDirectory } from '../airlocks/node.ts';
import { promiseOfOp } from '../airlocks/op-promise.ts';
import type { Fs, Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';
import { containmentOf, guardedPorts, isInside, unconfirmed } from './guarded-ports.ts';
import type { Containment } from './guarded-ports.ts';
import { wallNow } from './run.ts';

export const PLAN_OUTSIDE_NOTE =
  'plan: the copy is in the system temp folder, so paths outside the project may not resolve';

export const PLAN_UNLINKED_NOTE =
  'plan: node_modules was not linked, so dependency types are missing';

export const PLAN_FOLDER_PREFIX = '.be-plan-';

export const PLAN_FOLDER_ATTEMPTS = 100;

export interface PlanWorkspace extends AsyncDisposable {
  readonly root: string;
  readonly ports: Ports;
  readonly notes: readonly string[];
}

export class PlanWorkspaceError extends NamedError('PlanWorkspaceError')<{
  readonly message: string;
  readonly parent: string;
}> {}

type MakeFolder = (path: string) => Promise<boolean>;

interface Copy {
  readonly fs: Fs;
  readonly containment: Containment;
  readonly realRoot: string;
}

interface Folder {
  readonly source: string;
  readonly target: string;
  readonly walked: readonly string[];
}

function folderMaker(fs: Fs): MakeFolder {
  const { createDir } = fs;
  if (createDir === undefined) {
    return panic(
      new PlanWorkspaceError({
        message: 'plan: cannot make the copy: the file system has no createDir',
        parent: '',
      }),
    );
  }
  return async (path) => createDir.call(fs, path);
}

async function claimIn(parent: string, first: number, make: MakeFolder): Promise<string> {
  for (let offset = 0; offset < PLAN_FOLDER_ATTEMPTS; offset += 1) {
    const root = join(parent, `${PLAN_FOLDER_PREFIX}${String(first + offset)}`);
    if (await make(root)) return root;
  }
  return panic(
    new PlanWorkspaceError({
      message: `plan: no free folder name in ${parent}; remove old ${PLAN_FOLDER_PREFIX}* folders`,
      parent,
    }),
  );
}

interface Claimed {
  readonly root: string;
  readonly notes: readonly string[];
}

function claimFolderOp(project: string, first: number, make: MakeFolder): Op<Claimed> {
  return op('claimFolder')(async (): Promise<Claimed> => {
    const beside = await attempt(async () => claimIn(dirname(project), first, make));
    if (beside.kind === 'ok') return { root: beside.value, notes: [] };
    return { root: await claimIn(tmpdir(), first, make), notes: [PLAN_OUTSIDE_NOTE] };
  });
}

function isLeftOut(name: string): boolean {
  return name === '.git' || name.startsWith(PLAN_FOLDER_PREFIX) || SKIPPED_DIRECTORIES.has(name);
}

async function copyNames(names: readonly string[], folder: Folder, copy: Copy): Promise<void> {
  const real = await copy.containment.realpath(folder.source);
  const leadsBack =
    real === copy.realRoot || folder.walked.some((ancestor) => isInside(ancestor, real));
  if (leadsBack) return;
  const walked = [...folder.walked, real];
  for (const name of names.filter((entry) => !isLeftOut(entry))) {
    await promiseOfOp(
      copyEntryOp(
        { source: join(folder.source, name), target: join(folder.target, name), walked },
        copy,
      ),
    );
  }
}

function copyEntryOp(entry: Folder, copy: Copy): Op<void> {
  return op('copyEntry')(async (): Promise<void> => {
    const listed = await attempt(async () => copy.fs.list(entry.source));
    if (listed.kind === 'ok') return copyNames(listed.value, entry, copy);
    if (isNotDirectory(causeOf(listed))) {
      return copy.fs.writeText(entry.target, await copy.fs.readText(entry.source));
    }
    return isMissingPath(causeOf(listed)) ? undefined : panic(causeOf(listed));
  });
}

function linkDependenciesOp(project: string, root: string, fs: Fs): Op<readonly string[]> {
  return op('linkDependencies')(async (): Promise<readonly string[]> => {
    const dependencies = join(project, 'node_modules');
    if (!(await fs.exists(dependencies))) return [];
    const { link } = fs;
    if (link === undefined) return [PLAN_UNLINKED_NOTE];
    const linked = await attempt(async () =>
      link.call(fs, dependencies, join(root, 'node_modules')),
    );
    return linked.kind === 'ok' ? [] : [PLAN_UNLINKED_NOTE];
  });
}

interface Filled {
  readonly realRoot: string;
  readonly notes: readonly string[];
}

function fillCopyOp(project: string, root: string, fs: Fs, containment: Containment): Op<Filled> {
  return op('fillCopy')(async (): Promise<Filled> => {
    const real = await attempt(async () => containment.realpath(root));
    if (real.kind !== 'ok') return unconfirmed(root);
    const copy: Copy = { fs, containment, realRoot: real.value };
    await copyNames(await fs.list(project), { source: project, target: root, walked: [] }, copy);
    const notes = await promiseOfOp(linkDependenciesOp(project, root, fs));
    return { realRoot: real.value, notes };
  });
}

function acquirePlanWorkspaceOp(
  cwd: string,
  ports: Ports,
  context?: RunOptions,
): Op<PlanWorkspace> {
  return op('acquirePlanWorkspace')(async (): Promise<PlanWorkspace> => {
    const { fs } = ports;
    const containment = containmentOf(fs);
    const make = folderMaker(fs);
    const project = resolve(cwd);
    const claimed = await promiseOfOp(claimFolderOp(project, wallNow(context), make));
    const { root } = claimed;
    const filled = await attempt(async () =>
      promiseOfOp(fillCopyOp(project, root, fs, containment)),
    );
    if (filled.kind !== 'ok') {
      await attempt(async () => fs.remove(root));
      return panic(causeOf(filled));
    }
    return {
      root,
      ports: guardedPorts(filled.value.realRoot, ports, containment),
      notes: [...claimed.notes, ...filled.value.notes],
      [Symbol.asyncDispose]: async () => fs.remove(root),
    };
  });
}

export async function acquirePlanWorkspace(
  cwd: string,
  ports: Ports,
  context?: RunOptions,
): Promise<PlanWorkspace> {
  return promiseOfOp(acquirePlanWorkspaceOp(cwd, ports, context));
}
