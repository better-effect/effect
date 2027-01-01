import { join } from 'node:path';
import { NamedError, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { importSites } from './airlock-imports.ts';
import { writeAtomic } from './atomic-write.ts';
import { packageManager, writeManifest } from './deps-manifest.ts';
import type { Manager } from './deps-manifest.ts';
import type { DependencyPlan } from './deps-types.ts';
import { assertDestination, createGenerated } from './generate.ts';
import { pathsEntry } from './init/paths-entry.ts';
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

function hasImport(file: string, text: string, name: string): boolean {
  return importSites(file, text).some(({ specifier }) => specifier.startsWith(`${name}/`));
}

const addDependency = (path: string, name: string, spec: string, ports: Ports): Op<boolean> =>
  op('addAirlockDependency')(async (ctx): Promise<boolean> => {
    const absolute = join(path, 'package.json');
    const text = await ports.fs.readText(absolute);
    const parsed = settleSync((): unknown => JSON.parse(text));
    if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return false;
    const manifest = parsed.value;
    if (skipConsumer(manifest, name)) return false;
    const plan: DependencyPlan = {
      packageJsonPath: 'package.json',
      changes: [{ name, field: 'dependencies', action: 'added', spec }],
      install: false,
    };
    if ((await ports.fs.readText(absolute)) !== text) {
      return panic(
        new LibraryChangedError({ message: `Manifest changed during generation: ${absolute}` }),
      );
    }
    await ctx.use(writeManifest(absolute, text, manifest, plan, ports));
    return true;
  });

function skipConsumer(manifest: Readonly<Record<string, unknown>>, name: string): boolean {
  const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  return fields.some((field) => {
    if (!Object.hasOwn(manifest, field)) return false;
    const map = manifest[field];
    return !isRecord(map) || Object.hasOwn(map, name);
  });
}

class LibraryChangedError extends NamedError('LibraryChangedError')<{ readonly message: string }> {}

function expectsNoManifest(
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
): boolean {
  return placement.isLinked && placement.packages.every((item) => item.folder !== placement.folder);
}

const libraryManifestPath = (
  project: ProjectInfo,
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
  ports: Ports,
): Op<string | undefined> =>
  op('libraryManifestPath')(async (ctx): Promise<string | undefined> => {
    const file = `${placement.folder}/package.json`;
    const result = await ctx.use(
      createGenerated(project.cwd, file, libraryManifest(placement.name), ports),
    );
    if (result === 'collision' || (result === 'present' && expectsNoManifest(placement))) {
      return panic(
        new LibraryChangedError({ message: `Library appeared during generation: ${file}` }),
      );
    }
    return result === 'written' ? file : undefined;
  });

const rootManifestOf = (
  project: ProjectInfo,
  ports: Ports,
): Op<Readonly<Record<string, unknown>>> =>
  op('rootManifestOf')(async (ctx): Promise<Readonly<Record<string, unknown>>> => {
    const read = await ctx.use(
      settle(
        op('readRootManifest')(
          async () => await ports.fs.readText(join(project.cwd, 'package.json')),
        ),
      ),
    );
    if (read.kind === 'aborted') return panic(read.reason);
    if (read.kind !== 'ok') return project.packageJSON;
    const parsed = settleSync((): unknown => JSON.parse(read.value));
    return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : project.packageJSON;
  });

const importerOwners = (
  project: ProjectInfo,
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
  changedFiles: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('importerOwners')(async (ctx): Promise<readonly string[]> => {
    const owners = new Set<string>();
    for (const file of changedFiles) {
      if (relativeFolder(file, placement.folder) || !/\.(?:[cm]?[jt]sx?)$/u.test(file)) continue;
      const read = await ctx.use(
        settle(op('readImporter')(async () => await ports.fs.readText(join(project.cwd, file)))),
      );
      if (read.kind === 'aborted') return panic(read.reason);
      if (
        read.kind === 'ok' &&
        placement.name !== undefined &&
        hasImport(file, read.value, placement.name)
      ) {
        owners.add(ownerOf(file, placement.packages) ?? '');
      }
    }
    for (const item of placement.packages.filter(({ isApp }) => isApp)) owners.add(item.folder);
    owners.delete(placement.folder);
    return [...owners].toSorted();
  });

interface LibraryDependency {
  readonly name: string;
  readonly spec: string;
}

interface Consumers {
  readonly owners: readonly string[];
  readonly apps: ReadonlySet<string>;
}

const consumerDependencies = (
  project: ProjectInfo,
  { owners, apps }: Consumers,
  { name, spec }: LibraryDependency,
  ports: Ports,
  into: string[],
): Op<void> =>
  op('consumerDependencies')(async (ctx): Promise<void> => {
    for (const owner of owners) {
      const root = owner === '';
      const path = root ? project.cwd : join(project.cwd, owner);
      if (!apps.has(owner) && !(await ports.fs.exists(join(path, 'package.json')))) continue;
      const manifestFile = root ? 'package.json' : `${owner}/package.json`;
      await ctx.use(assertDestination(project.cwd, manifestFile, ports));
      if (await ctx.use(addDependency(path, name, spec, ports))) {
        into.push(manifestFile);
      }
    }
  });

const linkPathsConfig = (
  project: ProjectInfo,
  placement: Extract<AirlockPlacement, { readonly kind: 'library' }>,
  ports: Ports,
  into: string[],
): Op<void> =>
  op('linkPathsConfig')(async (ctx): Promise<void> => {
    const { name, moduleFolder, pathsConfig } = placement;
    if (name === undefined || pathsConfig === undefined) return;
    await ctx.use(assertDestination(project.cwd, pathsConfig, ports));
    const path = join(project.cwd, pathsConfig);
    const text = await ports.fs.readText(path);
    const entry = pathsEntry(pathsConfig, text, { name, moduleFolder });
    if (entry.kind === 'present') return;
    if (entry.kind === 'refused') {
      return panic(
        new LibraryChangedError({ message: `Config changed during generation: ${path}` }),
      );
    }
    await ctx.use(writeAtomic(ports, path, entry.text));
    into.push(pathsConfig);
  });

interface AirlockFiles {
  readonly generated: readonly GeneratedFile[];
  readonly changedFiles: readonly string[];
}

export const linkAirlockLibrary = (
  project: ProjectInfo,
  placement: AirlockPlacement,
  { generated, changedFiles }: AirlockFiles,
  ports: Ports,
  into: string[],
): Op<void> =>
  op('linkAirlockLibrary')(async (ctx): Promise<void> => {
    if (placement.kind !== 'library') return;
    const manifest = await ctx.use(libraryManifestPath(project, placement, ports));
    if (manifest !== undefined) into.push(manifest);
    await ctx.use(linkPathsConfig(project, placement, ports, into));
    if (!placement.isLinked || placement.name === undefined) return;
    const rootManifest = await ctx.use(rootManifestOf(project, ports));
    const spec = managerSpec(await packageManager(project, rootManifest, ports));
    const files = new Set(changedFiles);
    for (const file of generated) {
      if (file.module.startsWith('src/migrated/')) files.add(file.path);
    }
    const owners = await ctx.use(importerOwners(project, placement, [...files], ports));
    const dependency = { name: placement.name, spec };
    const apps = new Set(
      placement.packages.filter((item) => item.isApp).map((item) => item.folder),
    );
    await ctx.use(consumerDependencies(project, { owners, apps }, dependency, ports, into));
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
    const changed: string[] = [];
    const files = { generated, changedFiles };
    await ctx.use(linkAirlockLibrary(project, placement, files, ports, changed));
    return changed.toSorted();
  });
