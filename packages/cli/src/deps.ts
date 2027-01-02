import { join, posix, relative, sep } from 'node:path';
import { NamedError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { byoAreaOf } from './byo-packages.ts';
import { cleanTsconfigs, packageManager, writeManifest } from './deps-manifest.ts';
import { isEffectPackage } from './check/package-json.ts';
import type {
  ByoKept,
  DependencyOutcome,
  DependencyPlan,
  DepSource,
  UsedImport,
} from './deps-types.ts';
import {
  isOtelSpecifier,
  isZodSpecifier,
  OTEL_API,
  OTEL_API_RANGE,
  PACKAGE_JSON,
  VITEST_RANGE,
  ZOD_RANGE,
} from './deps-types.ts';
import type { Ports } from './ports.ts';
import { isNote, planScript, TOOLING_BINARIES } from './tooling-cleanup.ts';
import type { ScriptEdit } from './tooling-cleanup.ts';
import type { DependencyChange, ProjectInfo, ToolingChange } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';

export const RELEASE_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  '@better-effect/core': '0.1.0-alpha.0',
  '@better-effect/wire': '0.1.0-alpha.0',
  '@better-effect/cache': '0.1.0-alpha.0',
  '@better-effect/schedule': '0.1.0-alpha.0',
  '@better-effect/test': '0.1.0-alpha.0',
  '@better-effect/kit': '0.1.0-alpha.0',
  '@better-effect/schema': '0.1.0-alpha.0',
  '@better-effect/sync': '0.1.0-alpha.0',
});

const SCOPE_PREFIX = '@better-effect/';
const KIT_PACKAGE = '@better-effect/kit';
const RUNNER_PLUGIN = '@effect/vitest';
const RUNNER = 'vitest';

export const THIRD_PARTY_ADDITIONS: Readonly<Record<string, string>> = Object.freeze({
  zod: ZOD_RANGE,
  [OTEL_API]: OTEL_API_RANGE,
});

type DependencyField = DependencyChange['field'];

class UnknownPackageError extends NamedError('UnknownPackageError')<{ readonly message: string }> {}
class MissingTarballError extends NamedError('MissingTarballError')<{ readonly message: string }> {}
class ManifestShapeError extends NamedError('ManifestShapeError')<{ readonly message: string }> {}

const TOP_LEVEL_FIELDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
  'overrides',
  'resolutions',
] as const);

function entriesOf(
  manifest: Readonly<Record<string, unknown>>,
  field: DependencyField,
): readonly (readonly [string, string])[] {
  const holder = field === 'pnpm.overrides' ? manifest['pnpm'] : manifest;
  const value = isRecord(holder)
    ? holder[field === 'pnpm.overrides' ? 'overrides' : field]
    : undefined;
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([name, spec]) =>
    typeof spec === 'string' ? [[name, spec] as const] : [],
  );
}

function packageOf(specifier: string): string | undefined {
  if (!specifier.startsWith(SCOPE_PREFIX)) return undefined;
  const name = specifier.slice(SCOPE_PREFIX.length).split('/')[0];
  return name === undefined || name === '' ? undefined : `${SCOPE_PREFIX}${name}`;
}

function tarballSpec(
  project: ProjectInfo,
  source: Extract<DepSource, { kind: 'tarballs' }>,
  name: string,
  version: string | undefined,
): string {
  const short = name.slice(SCOPE_PREFIX.length);
  const prefix = `better-effect-${short}-`;
  const candidates = source.files
    .filter((file) => file.startsWith(prefix) && /^\d.*\.tgz$/.test(file.slice(prefix.length)))
    .toSorted();
  const exact = version === undefined ? undefined : `${prefix}${version}.tgz`;
  const file = candidates.find((candidate) => candidate === exact) ?? candidates.at(-1);
  if (file === undefined) {
    return panic(
      new MissingTarballError({
        message: `no tarball for ${name} in ${source.dir} (expected ${prefix}<version>.tgz)`,
      }),
    );
  }
  const directory = relative(project.cwd, source.dir).split(sep).join('/');
  return `file:${directory === '' ? file : posix.join(directory, file)}`;
}

function planRemovals(
  project: ProjectInfo,
  stillImported: ReadonlySet<string>,
): { readonly kept: Set<string>; readonly changes: DependencyChange[] } {
  const kept = new Set<string>();
  const changes: DependencyChange[] = [];
  const fields: readonly DependencyField[] = [...TOP_LEVEL_FIELDS, 'pnpm.overrides'];
  for (const field of fields) {
    for (const [name, spec] of entriesOf(project.packageJSON, field)) {
      if (!isEffectPackage(name)) continue;
      if (stillImported.has(name)) kept.add(name);
      else changes.push({ name, field, action: 'removed', spec });
    }
  }
  return { kept, changes };
}

function neededPackages(
  project: ProjectInfo,
  usedImports: readonly UsedImport[],
): Map<string, boolean> {
  const production = new Map<string, boolean>();
  for (const used of usedImports) {
    if (isZodSpecifier(used.specifier) || isOtelSpecifier(used.specifier)) continue;
    const name = project.importStyle === 'kit' ? KIT_PACKAGE : packageOf(used.specifier);
    if (name === undefined) continue;
    production.set(name, (production.get(name) ?? false) || used.production);
  }
  return production;
}

function productionFlags(
  project: ProjectInfo,
  changed: readonly UsedImport[],
  everywhere: readonly UsedImport[],
): Map<string, boolean> {
  const flags = neededPackages(project, changed);
  for (const [name, isProduction] of neededPackages(project, everywhere)) {
    if (isProduction && flags.has(name)) flags.set(name, true);
  }
  return flags;
}

function specFor(project: ProjectInfo, source: DepSource, name: string): string {
  const version = RELEASE_VERSIONS[name];
  if (source.kind !== 'registry') return tarballSpec(project, source, name, version);
  if (version === undefined) {
    return panic(
      new UnknownPackageError({
        message: `unknown better-effect package ${name}: no release version`,
      }),
    );
  }
  return version;
}

function additionChanges(
  name: string,
  field: DependencyField,
  spec: string,
  current: Readonly<Record<'dependencies' | 'devDependencies', ReadonlyMap<string, string>>>,
): DependencyChange[] {
  const have = current.dependencies.get(name) ?? current.devDependencies.get(name);
  const haveField = current.dependencies.has(name) ? 'dependencies' : 'devDependencies';
  if (have === undefined) return [{ name, field, action: 'added', spec }];
  if (haveField === field) {
    if (have === spec) return [];
    return [
      { name, field: haveField, action: 'removed', spec: have },
      { name, field: haveField, action: 'added', spec },
    ];
  }
  return [
    { name, field: haveField, action: 'removed', spec: have },
    { name, field, action: 'added', spec: have },
  ];
}

const DECLARING_FIELDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const);

export function majorOf(spec: string): number | undefined {
  const match = /^[\^~=v]*(\d+)(?:\.|$)/.exec(spec.trim());
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

interface ThirdParty {
  readonly name: string;
  readonly isImport: (specifier: string) => boolean;
  readonly spec: string;
  readonly need: string;
}

const ZOD: ThirdParty = Object.freeze({
  name: 'zod',
  isImport: isZodSpecifier,
  spec: ZOD_RANGE,
  need: 'the migrated schemas need zod ^4.1.0 (the peer range of `@better-effect/schema`)',
});

const OTEL: ThirdParty = Object.freeze({
  name: OTEL_API,
  isImport: isOtelSpecifier,
  spec: OTEL_API_RANGE,
  need: `the meters that the codemod writes need ${OTEL_API} ${OTEL_API_RANGE}`,
});

function isOlderMajor(version: string, spec: string): boolean {
  const major = majorOf(version);
  const pinned = majorOf(spec);
  return major !== undefined && pinned !== undefined && major < pinned;
}

function planThirdParty(
  project: ProjectInfo,
  usedImports: readonly UsedImport[],
  { name, isImport, spec, need }: ThirdParty,
): { readonly changes: DependencyChange[]; readonly notes: string[]; readonly byo: ByoKept[] } {
  const imports = usedImports.filter((used) => isImport(used.specifier));
  if (imports.length === 0) return { changes: [], notes: [], byo: [] };
  const version = DECLARING_FIELDS.flatMap((field) =>
    entriesOf(project.packageJSON, field).filter(([declared]) => declared === name),
  )[0]?.[1];
  if (version !== undefined) {
    const area = byoAreaOf(name);
    const note = `deps: ${name} ${version} is kept, but ${need}; upgrade ${name}`;
    return {
      changes: [],
      notes: isOlderMajor(version, spec) ? [note] : [],
      byo: area === undefined ? [] : [{ area, name, version }],
    };
  }
  const field = imports.some((used) => used.production) ? 'dependencies' : 'devDependencies';
  return { changes: [{ name, field, action: 'added', spec }], notes: [], byo: [] };
}

function planRunner(
  project: ProjectInfo,
  changes: readonly DependencyChange[],
): DependencyChange[] {
  const removesPlugin = changes.some(
    (change) =>
      change.name === RUNNER_PLUGIN &&
      change.action === 'removed' &&
      DECLARING_FIELDS.some((field) => field === change.field),
  );
  if (!removesPlugin) return [];
  const isDeclared = DECLARING_FIELDS.some((field) =>
    entriesOf(project.packageJSON, field).some(([name]) => name === RUNNER),
  );
  return isDeclared
    ? []
    : [{ name: RUNNER, field: 'devDependencies', action: 'added', spec: VITEST_RANGE }];
}

function packageAdditions(
  project: ProjectInfo,
  source: DepSource,
  production: ReadonlyMap<string, boolean>,
): DependencyChange[] {
  const current = {
    dependencies: new Map(entriesOf(project.packageJSON, 'dependencies')),
    devDependencies: new Map(entriesOf(project.packageJSON, 'devDependencies')),
  };
  return [...production.keys()].toSorted().flatMap((name) => {
    const field = production.get(name) === true ? 'dependencies' : 'devDependencies';
    return additionChanges(name, field, specFor(project, source, name), current);
  });
}

export function planDependencies(
  project: ProjectInfo,
  usedImports: readonly UsedImport[],
  source: DepSource,
  options?: {
    readonly install?: boolean;
    readonly stillImported?: readonly string[];
    readonly projectImports?: readonly UsedImport[];
  },
): DependencyPlan {
  const { kept, changes } = planRemovals(project, new Set(options?.stillImported ?? []));
  const production = productionFlags(project, usedImports, options?.projectImports ?? []);
  changes.push(...packageAdditions(project, source, production));
  const parties = [ZOD, OTEL].map((party) => planThirdParty(project, usedImports, party));
  changes.push(...parties.flatMap((party) => party.changes));
  const byo = parties.flatMap((party) => party.byo);
  const notes = parties.flatMap((party) => party.notes);
  changes.push(...planRunner(project, changes));
  const cleanup = planToolingCleanup(project, changes);
  return {
    packageJsonPath: PACKAGE_JSON,
    changes,
    install: options?.install ?? true,
    ...(kept.size === 0 ? {} : { kept: [...kept].toSorted() }),
    ...cleanup,
    ...(byo.length === 0 ? {} : { byo }),
    ...(notes.length === 0 ? {} : { notes }),
  };
}

function planToolingCleanup(
  project: ProjectInfo,
  changes: readonly DependencyChange[],
): Pick<DependencyPlan, 'tooling' | 'scriptEdits' | 'removedTooling'> {
  const removedTooling = [
    ...new Set(
      changes
        .filter(
          (change) => change.action === 'removed' && TOOLING_BINARIES[change.name] !== undefined,
        )
        .map((change) => change.name),
    ),
  ].toSorted();
  if (removedTooling.length === 0) return {};
  const binaries = removedTooling.flatMap((name) => TOOLING_BINARIES[name] ?? []);
  const scripts = project.packageJSON['scripts'];
  const edits: ScriptEdit[] = [];
  const tooling: ToolingChange[] = [];
  const names = removedTooling.join(', ');
  for (const [name, command] of isRecord(scripts) ? Object.entries(scripts) : []) {
    if (typeof command !== 'string') continue;
    const planned = planScript(name, command, binaries, names);
    if (planned === undefined) continue;
    if (isNote(planned)) {
      tooling.push(planned);
      continue;
    }
    edits.push(planned);
    tooling.push({
      kind: planned.command === undefined ? 'script-removed' : 'script-changed',
      file: PACKAGE_JSON,
      name,
      before: command,
      ...(planned.command === undefined ? {} : { after: planned.command }),
      reason: `called the binary of removed ${names}`,
    });
  }
  return { tooling, scriptEdits: edits, removedTooling };
}

export const applyDependencies = (
  project: ProjectInfo,
  plan: DependencyPlan,
  ports: Ports,
): Op<DependencyOutcome> =>
  op('applyDependencies')(async (ctx): Promise<DependencyOutcome> => {
    const path = join(project.cwd, plan.packageJsonPath);
    const text = await ports.fs.readText(path);
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) {
      return panic(
        new ManifestShapeError({ message: `${plan.packageJsonPath} is not a JSON object` }),
      );
    }
    await ctx.use(writeManifest(path, text, parsed, plan, ports));
    const tooling = [
      ...(plan.tooling ?? []),
      ...(await ctx.use(cleanTsconfigs(project, plan.removedTooling ?? [], ports))),
    ];
    const toolingPart = tooling.length === 0 ? {} : { tooling };
    if (!plan.install) {
      return {
        changes: plan.changes,
        ...toolingPart,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      };
    }
    const manager = await packageManager(project, parsed, ports);
    const result = await ports.exec.run(manager, ['install'], project.cwd, { signal: ctx.signal });
    const failed = result.code !== 0;
    return {
      changes: plan.changes,
      ...toolingPart,
      installCode: result.code,
      installOutput: failed ? `${result.stdout}${result.stderr}`.trim() : '',
      exitCode: failed ? 7 : 0,
    };
  });
