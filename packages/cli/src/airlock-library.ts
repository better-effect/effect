import { dirname, join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { packageManager, writeManifest } from './deps-manifest.ts';
import type { Manager } from './deps-manifest.ts';
import type { DependencyPlan } from './deps-types.ts';
import { importSites } from './generate.ts';
import { airlockPlacementOf } from './init/placement.ts';
import type { AirlockPlacement } from './init/placement.ts';
import type { Ports } from './ports.ts';
import type { GeneratedFile, ProjectInfo } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';

function moduleOf(generated: readonly GeneratedFile[]): boolean {
  return generated.some((file) => file.module.startsWith('airlocks/'));
}

function libraryManifest(name: string | undefined): string {
  return JSON.stringify(
    {
      ...(name === undefined ? {} : { name }),
      version: '0.0.0',
      private: true,
      type: 'module',
      exports: { './*': './src/*.ts' },
    },
    null,
    2,
  );
}

function managerSpec(manager: Manager): string {
  return manager === 'pnpm' || manager === 'bun' ? 'workspace:*' : '*';
}

function relativeFolder(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

function ownerOf(
  file: string,
  packages: readonly { readonly folder: string }[],
): string | undefined {
  return packages
    .filter((item) => relativeFolder(file, item.folder))
    .toSorted((left, right) => right.folder.length - left.folder.length)[0]?.folder;
}

function hasImport(text: string, name: string): boolean {
  return importSites(text).some(({ specifier }) => specifier.startsWith(`${name}/`));
}

const addDependency = (path: string, name: string, spec: string, ports: Ports): Op<boolean> =>
  op('addAirlockDependency')(async (ctx): Promise<boolean> => {
    const absolute = join(path, 'package.json');
    const read = await attempt(async () => await ports.fs.readText(absolute));
    if (read.kind !== 'ok') return false;
    const parsed = await attempt(async (): Promise<unknown> => JSON.parse(read.value));
    if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return false;
    const manifest = parsed.value;
    if (alreadyDependsOn(manifest, name)) return false;
    const plan: DependencyPlan = {
      packageJsonPath: 'package.json',
      changes: [{ name, field: 'dependencies', action: 'added', spec }],
      install: false,
    };
    await ctx.use(writeManifest(absolute, read.value, manifest, plan, ports));
    return true;
  });

function alreadyDependsOn(manifest: Readonly<Record<string, unknown>>, name: string): boolean {
  const fields = [
    manifest['dependencies'],
    manifest['devDependencies'],
    manifest['peerDependencies'],
    manifest['optionalDependencies'],
  ];
  return fields.some((value) => isRecord(value) && Object.hasOwn(value, name));
}

const libraryManifestPath = (
  project: ProjectInfo,
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
  ports: Ports,
): Op<string | undefined> =>
  op('libraryManifestPath')(async (): Promise<string | undefined> => {
    const manifestPath = join(project.cwd, placement.folder, 'package.json');
    if (await ports.fs.exists(manifestPath)) return undefined;
    if (ports.fs.createDir !== undefined) await ports.fs.createDir(dirname(manifestPath));
    await ports.fs.writeText(manifestPath, libraryManifest(placement.name));
    return `${placement.folder}/package.json`;
  });

const rootManifestOf = (
  project: ProjectInfo,
  ports: Ports,
): Op<Readonly<Record<string, unknown>>> =>
  op('rootManifestOf')(async (): Promise<Readonly<Record<string, unknown>>> => {
    const read = await attempt(
      async () => await ports.fs.readText(join(project.cwd, 'package.json')),
    );
    if (read.kind !== 'ok') return project.packageJSON;
    const parsed = await attempt(async (): Promise<unknown> => JSON.parse(read.value));
    return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : project.packageJSON;
  });

const importerOwners = (
  project: ProjectInfo,
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
  changedFiles: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('importerOwners')(async (): Promise<readonly string[]> => {
    const owners = new Set<string>();
    for (const file of changedFiles) {
      if (relativeFolder(file, placement.folder) || !/\.(?:[cm]?[jt]sx?)$/u.test(file)) continue;
      const read = await attempt(async () => await ports.fs.readText(join(project.cwd, file)));
      if (
        read.kind === 'ok' &&
        placement.name !== undefined &&
        hasImport(read.value, placement.name)
      ) {
        owners.add(ownerOf(file, placement.packages) ?? '');
      }
    }
    for (const item of placement.packages) if (item.isApp) owners.add(item.folder);
    return [...owners].toSorted();
  });

const consumerDependencies = (
  project: ProjectInfo,
  owners: readonly string[],
  name: string,
  spec: string,
  ports: Ports,
): Op<readonly string[]> =>
  op('consumerDependencies')(async (ctx): Promise<readonly string[]> => {
    const changed: string[] = [];
    for (const owner of owners) {
      const root = owner === '';
      const path = root ? project.cwd : join(project.cwd, owner);
      if (!(await ports.fs.exists(join(path, 'package.json')))) continue;
      if (await ctx.use(addDependency(path, name, spec, ports))) {
        changed.push(root ? 'package.json' : `${owner}/package.json`);
      }
    }
    return changed;
  });

export const ensureAirlockLibrary = (
  project: ProjectInfo,
  generated: readonly GeneratedFile[],
  changedFiles: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('ensureAirlockLibrary')(async (ctx): Promise<readonly string[]> => {
    if (!moduleOf(generated)) return [];
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    if (placement.kind !== 'library') return [];
    const manifest = await ctx.use(libraryManifestPath(project, placement, ports));
    const changed = manifest === undefined ? [] : [manifest];
    if (!placement.isLinked || placement.name === undefined) return changed;
    const rootManifest = await ctx.use(rootManifestOf(project, ports));
    const spec = managerSpec(await packageManager(project, rootManifest, ports));
    const owners = await ctx.use(importerOwners(project, placement, changedFiles, ports));
    changed.push(
      ...(await ctx.use(consumerDependencies(project, owners, placement.name, spec, ports))),
    );
    return changed.toSorted();
  });
