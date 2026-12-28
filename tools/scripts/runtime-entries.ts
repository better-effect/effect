import { existsSync, readdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { BuildResult, Plugin } from 'esbuild';
import { isRecordOrArray } from '@better-effect/kernel/guards';

export type RuntimeTarget = 'browser' | 'workers';

export interface RuntimeBuild {
  readonly platform: 'browser' | 'neutral';
  readonly conditions: readonly string[];
  readonly mainFields: readonly string[];
}

export interface LibraryPackage {
  readonly folder: string;
  readonly name: string;
  readonly peers: readonly string[];
}

export const LIBRARY_TAG = 'scope:lib';
export const NODE_RUNTIME_TAG = 'runtime:node';
export const SOURCE_CONDITION = '@better-effect/source';
export const RUNTIME_SYNTAX_TARGET = 'es2022';
export const RUNTIME_MAIN_FIELDS: readonly string[] = ['browser', 'module', 'main'];
export const WORKERS_CONDITIONS: readonly string[] = ['workerd', 'worker', 'browser'];
export const NO_NODE_BUILTINS_PLUGIN = 'no-node-builtins';

export const RUNTIME_TARGETS: Readonly<Record<RuntimeTarget, RuntimeBuild>> = {
  browser: {
    platform: 'browser',
    conditions: [SOURCE_CONDITION],
    mainFields: RUNTIME_MAIN_FIELDS,
  },
  workers: {
    platform: 'neutral',
    conditions: [SOURCE_CONDITION, ...WORKERS_CONDITIONS],
    mainFields: RUNTIME_MAIN_FIELDS,
  },
};

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

async function readJSON(file: string): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(file).href, { with: { type: 'json' } });
  return isRecordOrArray(loaded) ? loaded['default'] : undefined;
}

async function libraryOf(packages: string, name: string): Promise<LibraryPackage | undefined> {
  const folder = path.join(packages, name);
  const projectFile = path.join(folder, 'project.json');
  if (!existsSync(projectFile)) return undefined;
  const project = await readJSON(projectFile);
  const tags = isRecordOrArray(project) ? stringsOf(project['tags']) : [];
  if (!tags.includes(LIBRARY_TAG) || tags.includes(NODE_RUNTIME_TAG)) return undefined;
  const manifest = await readJSON(path.join(folder, 'package.json'));
  const manifestName = isRecordOrArray(manifest) ? manifest['name'] : undefined;
  const peerField = isRecordOrArray(manifest) ? manifest['peerDependencies'] : undefined;
  return {
    folder,
    name: typeof manifestName === 'string' ? manifestName : '',
    peers: isRecordOrArray(peerField) ? Object.keys(peerField) : [],
  };
}

export async function libraryPackages(root: string): Promise<readonly LibraryPackage[]> {
  const packages = path.join(root, 'packages');
  const found: LibraryPackage[] = [];
  for (const name of readdirSync(packages).toSorted()) {
    const library = await libraryOf(packages, name);
    if (library !== undefined) found.push(library);
  }
  return found;
}

function noNodeBuiltins(target: RuntimeTarget): Plugin {
  return {
    name: NO_NODE_BUILTINS_PLUGIN,
    setup: (pluginBuild) => {
      pluginBuild.onResolve({ filter: /.*/ }, (args) =>
        args.path.startsWith('node:') || isBuiltin(args.path)
          ? {
              errors: [
                {
                  text: `Node builtin "${args.path}" is not available in the ${target} target`,
                },
              ],
            }
          : undefined,
      );
    },
  };
}

export async function bundleRootEntry(
  library: LibraryPackage,
  target: RuntimeTarget,
): Promise<BuildResult> {
  const { platform, conditions, mainFields } = RUNTIME_TARGETS[target];
  return build({
    entryPoints: [library.name],
    absWorkingDir: library.folder,
    bundle: true,
    write: false,
    format: 'esm',
    target: RUNTIME_SYNTAX_TARGET,
    logLevel: 'silent',
    platform,
    conditions: [...conditions],
    mainFields: [...mainFields],
    external: library.peers.flatMap((peer) => [peer, `${peer}/*`]),
    plugins: [noNodeBuiltins(target)],
  });
}
