import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { causeOf, NamedError, panic } from '@better-effect/core';
import type { RunContext } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath, isNotDirectory } from '../airlocks/node.ts';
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

async function claimFolder(
  project: string,
  first: number,
  make: MakeFolder,
): Promise<{ readonly root: string; readonly notes: readonly string[] }> {
  const beside = await attempt(async () => claimIn(dirname(project), first, make));
  if (beside.kind === 'ok') return { root: beside.value, notes: [] };
  return { root: await claimIn(tmpdir(), first, make), notes: [PLAN_OUTSIDE_NOTE] };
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
    await copyEntry(
      { source: join(folder.source, name), target: join(folder.target, name), walked },
      copy,
    );
  }
}

async function copyEntry(entry: Folder, copy: Copy): Promise<void> {
  const listed = await attempt(async () => copy.fs.list(entry.source));
  if (listed.kind === 'ok') return copyNames(listed.value, entry, copy);
  if (isNotDirectory(causeOf(listed))) {
    return copy.fs.writeText(entry.target, await copy.fs.readText(entry.source));
  }
  return isMissingPath(causeOf(listed)) ? undefined : panic(causeOf(listed));
}

async function linkDependencies(project: string, root: string, fs: Fs): Promise<readonly string[]> {
  const dependencies = join(project, 'node_modules');
  if (!(await fs.exists(dependencies))) return [];
  const { link } = fs;
  if (link === undefined) return [PLAN_UNLINKED_NOTE];
  const linked = await attempt(async () => link.call(fs, dependencies, join(root, 'node_modules')));
  return linked.kind === 'ok' ? [] : [PLAN_UNLINKED_NOTE];
}

async function fillCopy(
  project: string,
  root: string,
  fs: Fs,
  containment: Containment,
): Promise<{ readonly realRoot: string; readonly notes: readonly string[] }> {
  const real = await attempt(async () => containment.realpath(root));
  if (real.kind !== 'ok') return unconfirmed(root);
  const copy: Copy = { fs, containment, realRoot: real.value };
  await copyNames(await fs.list(project), { source: project, target: root, walked: [] }, copy);
  return { realRoot: real.value, notes: await linkDependencies(project, root, fs) };
}

export async function acquirePlanWorkspace(
  cwd: string,
  ports: Ports,
  context?: RunContext,
): Promise<PlanWorkspace> {
  const { fs } = ports;
  const containment = containmentOf(fs);
  const make = folderMaker(fs);
  const project = resolve(cwd);
  const claimed = await claimFolder(project, wallNow(context), make);
  const { root } = claimed;
  const filled = await attempt(async () => fillCopy(project, root, fs, containment));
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
}
