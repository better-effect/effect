import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { join, posix } from 'node:path';
import type { Ports } from '../ports.ts';
import type { ProjectInfo } from '../types.ts';
import { MANIFEST } from './fix-agent-companions.ts';
import { gitRun } from './fix-agent-git.ts';
import type { Snapshot } from './fix-agent-git.ts';

export interface AgentRepository {
  readonly root: string;
  readonly prefix: string;
  readonly dependencies: readonly string[];
}

const NODE_MODULES = 'node_modules';
const LINE_END = Object.freeze(/\r?\n$/);

const PACKAGE_LIST_ARGS: readonly string[] = Object.freeze([
  'ls-files',
  '-z',
  '--',
  `:(glob)**/${MANIFEST}`,
  `:(exclude,glob)**/${NODE_MODULES}/**`,
]);

const COMMITTED_ARGS: readonly string[] = Object.freeze([
  'ls-tree',
  '-z',
  '--name-only',
  'HEAD',
  '--',
]);

const noRepositoryLine = (cwd: string): string =>
  `check --fix: git is needed for the agent step, and ${cwd} is not in a git repository; nothing was written`;

const notListedLine = (cause: string): string =>
  `check --fix: the packages of the repository cannot be listed: ${cause}; nothing was written`;

const namesOf = (raw: string): readonly string[] => raw.split('\0').filter((name) => name !== '');

async function placeOf(
  project: ProjectInfo,
  ports: Ports,
): Promise<Omit<AgentRepository, 'dependencies'> | undefined> {
  const below = await gitRun(ports, project.cwd, ['rev-parse', '--show-prefix']);
  if (!below.ok) return undefined;
  const prefix = below.out.replace(LINE_END, '').replace(/\/$/, '');
  if (prefix === '') return { root: project.cwd, prefix };
  const top = await gitRun(ports, project.cwd, ['rev-parse', '--show-toplevel']);
  return top.ok ? { root: top.out.replace(LINE_END, ''), prefix } : undefined;
}

function candidatesOf(prefix: string, manifests: readonly string[]): readonly string[] {
  const folders = ['', prefix, ...manifests.map((manifest) => posix.dirname(manifest))];
  return [...new Set(folders.map((folder) => posix.join(folder, NODE_MODULES)))].toSorted();
}

async function uncommittedOf(
  ports: Ports,
  root: string,
  prefix: string,
): Promise<readonly string[] | string> {
  const listed = await gitRun(ports, root, PACKAGE_LIST_ARGS);
  if (!listed.ok) return notListedLine(listed.cause);
  const candidates = candidatesOf(prefix, namesOf(listed.out));
  const committed = await gitRun(ports, root, [...COMMITTED_ARGS, ...candidates]);
  if (!committed.ok) return notListedLine(committed.cause);
  const held = new Set(namesOf(committed.out));
  return candidates.filter((candidate) => !held.has(candidate));
}

export const repositoryOf = (project: ProjectInfo, ports: Ports): Op<AgentRepository | string> =>
  op('repositoryOf')(async (ctx): Promise<AgentRepository | string> => {
    const place = await placeOf(project, ports);
    if (place === undefined) return noRepositoryLine(project.cwd);
    const candidates = await uncommittedOf(ports, place.root, place.prefix);
    if (typeof candidates === 'string') return candidates;
    const dependencies: string[] = [];
    for (const folder of candidates) {
      const probed = await ctx.use(
        settle(op('probeDependency')(async () => ports.fs.exists(join(place.root, folder)))),
      );
      if (probed.kind === 'aborted') return panic(probed.reason);
      if (probed.kind !== 'ok') {
        return `check --fix: ${folder} cannot be read: ${errorMessage(causeOf(probed))}; nothing was written`;
      }
      if (probed.value) dependencies.push(folder);
    }
    return { ...place, dependencies };
  });

export const linkDependencies = (
  repository: AgentRepository,
  linkDir: (target: string, path: string) => Promise<void>,
  dir: string,
): Op<string | undefined> =>
  op('linkDependencies')(async (ctx): Promise<string | undefined> => {
    for (const folder of repository.dependencies) {
      const linked = await ctx.use(
        settle(
          op('linkDependency')(async () =>
            linkDir(join(repository.root, folder), join(dir, folder)),
          ),
        ),
      );
      if (linked.kind === 'aborted') return panic(linked.reason);
      if (linked.kind !== 'ok') {
        return `${folder} cannot be linked into the isolated checkout: ${errorMessage(causeOf(linked))}`;
      }
    }
    return undefined;
  });

export function projectSnapshot(snapshot: Snapshot, prefix: string): Snapshot {
  if (prefix === '') return snapshot;
  return {
    tree: snapshot.tree,
    entries: snapshot.entries.map(({ file, mode }) => ({
      file: posix.relative(prefix, file),
      mode,
    })),
  };
}

export function isOutside(file: string): boolean {
  return file === '..' || file.startsWith('../');
}
