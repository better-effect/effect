import { join, posix, relative, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { refuse } from './airlocks/refuse.ts';
import { writeAtomic } from './atomic-write.ts';
import type { Ports } from './ports.ts';
import { isNote, planScript, removeTsconfigPlugins, TOOLING_BINARIES } from './tooling-cleanup.ts';
import type { ScriptEdit } from './tooling-cleanup.ts';
import type { DependencyChange, ProjectInfo, ToolingChange } from './types.ts';

export const RELEASE_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  '@better-effect/core': '0.1.0-alpha.0',
  '@better-effect/wire': '0.1.0-alpha.0',
  '@better-effect/cache': '0.1.0-alpha.0',
  '@better-effect/schedule': '0.1.0-alpha.0',
  '@better-effect/test': '0.1.0-alpha.0',
  '@better-effect/kit': '0.1.0-alpha.0',
  '@better-effect/schema': '0.1.0-alpha.0',
});

export const ZOD_RANGE = '^4.6.7';

export function isZodSpecifier(specifier: string): boolean {
  return specifier === 'zod' || specifier.startsWith('zod/');
}

export type DepSource =
  | { readonly kind: 'registry' }
  | {
      readonly kind: 'tarballs';
      readonly dir: string;
      readonly files: readonly string[];
    };

export interface UsedImport {
  readonly specifier: string;
  readonly production: boolean;
}

export interface DependencyPlan {
  readonly packageJsonPath: string;
  readonly changes: readonly DependencyChange[];
  readonly install: boolean;
  readonly kept?: readonly string[];
  readonly tooling?: readonly ToolingChange[];
  readonly scriptEdits?: readonly ScriptEdit[];
  readonly removedTooling?: readonly string[];
  readonly notes?: readonly string[];
}

export interface DependencyOutcome {
  readonly changes: readonly DependencyChange[];
  readonly installCode: number | undefined;
  readonly installOutput: string;
  readonly tooling?: readonly ToolingChange[];
  readonly exitCode: 0 | 7;
}

export const PACKAGE_JSON = 'package.json';

const SCOPE_PREFIX = '@better-effect/';
const KIT_PACKAGE = '@better-effect/kit';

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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entriesOf(
  packageJson: Readonly<Record<string, unknown>>,
  field: DependencyField,
): readonly (readonly [string, string])[] {
  const holder = field === 'pnpm.overrides' ? packageJson['pnpm'] : packageJson;
  const value = isRecord(holder)
    ? holder[field === 'pnpm.overrides' ? 'overrides' : field]
    : undefined;
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([name, spec]) =>
    typeof spec === 'string' ? [[name, spec] as const] : [],
  );
}

const isEffectName = (name: string): boolean => name === 'effect' || name.startsWith('@effect/');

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
  const file =
    candidates.find((candidate) => candidate === exact) ?? candidates[candidates.length - 1];
  if (file === undefined) {
    return refuse(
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
    for (const [name, spec] of entriesOf(project.packageJson, field)) {
      if (!isEffectName(name)) continue;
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
    if (isZodSpecifier(used.specifier)) continue;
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
    return refuse(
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

const ZOD_DECLARING_FIELDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const);

function majorOf(spec: string): number | undefined {
  const match = /^[\^~=v]*(\d+)(?:\.|$)/.exec(spec.trim());
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function planZod(
  project: ProjectInfo,
  usedImports: readonly UsedImport[],
): { readonly changes: DependencyChange[]; readonly notes: string[] } {
  const zodImports = usedImports.filter((used) => isZodSpecifier(used.specifier));
  if (zodImports.length === 0) return { changes: [], notes: [] };
  const existing = ZOD_DECLARING_FIELDS.flatMap((field) =>
    entriesOf(project.packageJson, field).filter(([name]) => name === 'zod'),
  );
  const first = existing[0];
  if (first !== undefined) {
    const major = majorOf(first[1]);
    const notes =
      major !== undefined && major < 4
        ? [
            `deps: zod ${first[1]} is kept, but \`zod/mini\` needs zod >= 4.1; upgrade zod (the migrated schemas import \`zod/mini\`)`,
          ]
        : [];
    return { changes: [], notes };
  }
  const field = zodImports.some((used) => used.production) ? 'dependencies' : 'devDependencies';
  return { changes: [{ name: 'zod', field, action: 'added', spec: ZOD_RANGE }], notes: [] };
}

function packageAdditions(
  project: ProjectInfo,
  source: DepSource,
  production: ReadonlyMap<string, boolean>,
): DependencyChange[] {
  const current = {
    dependencies: new Map(entriesOf(project.packageJson, 'dependencies')),
    devDependencies: new Map(entriesOf(project.packageJson, 'devDependencies')),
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
  const zod = planZod(project, usedImports);
  changes.push(...zod.changes);
  const cleanup = planToolingCleanup(project, changes);
  return {
    packageJsonPath: PACKAGE_JSON,
    changes,
    install: options?.install ?? true,
    ...(kept.size === 0 ? {} : { kept: [...kept].toSorted() }),
    ...cleanup,
    ...(zod.notes.length === 0 ? {} : { notes: zod.notes }),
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
  const scripts = project.packageJson['scripts'];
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

function indentOf(text: string): string {
  return /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
}

function isSorted(keys: readonly string[]): boolean {
  return keys.every((key, index) => index === 0 || (keys[index - 1] ?? '') <= key);
}

function sortedIfSorted(
  existing: Readonly<Record<string, unknown>>,
  added: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  const addedNames = Object.keys(added).toSorted();
  for (const name of addedNames) merged[name] = added[name];
  if (!isSorted(Object.keys(existing))) return merged;
  return Object.fromEntries(
    Object.entries(merged).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

function pnpmWithout(pnpm: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(pnpm).filter(([key, value]) => !(key === 'overrides' && isEmptyRecord(value))),
  );
}

function isEmptyRecord(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length === 0;
}

function dropEntry(
  holder: Readonly<Record<string, unknown>>,
  key: string,
  name: string,
): Readonly<Record<string, unknown>> {
  const map = holder[key];
  if (!isRecord(map)) return holder;
  const rest = Object.fromEntries(Object.entries(map).filter(([entry]) => entry !== name));
  return { ...holder, [key]: rest };
}

function withRemovals(
  manifest: Readonly<Record<string, unknown>>,
  removed: readonly DependencyChange[],
): Record<string, unknown> {
  let top: Readonly<Record<string, unknown>> = manifest;
  let pnpm: Readonly<Record<string, unknown>> = isRecord(manifest['pnpm']) ? manifest['pnpm'] : {};
  for (const change of removed) {
    if (change.field === 'pnpm.overrides') pnpm = dropEntry(pnpm, 'overrides', change.name);
    else top = dropEntry(top, change.field, change.name);
  }
  const touched = new Set<string>(removed.map((change) => change.field.split('.')[0] ?? ''));
  const withPnpm = {
    ...top,
    ...(isRecord(manifest['pnpm']) ? { pnpm: pnpmWithout(pnpm) } : {}),
  };
  return Object.fromEntries(
    Object.entries(withPnpm).filter(([key, value]) => !(touched.has(key) && isEmptyRecord(value))),
  );
}

function withScriptEdits(
  manifest: Record<string, unknown>,
  edits: readonly ScriptEdit[],
): Record<string, unknown> {
  const scripts = manifest['scripts'];
  if (edits.length === 0 || !isRecord(scripts)) return manifest;
  const next: Record<string, unknown> = {};
  for (const [name, command] of Object.entries(scripts)) {
    const edit = edits.find((candidate) => candidate.name === name);
    if (edit === undefined) next[name] = command;
    else if (edit.command !== undefined) next[name] = edit.command;
  }
  if (Object.keys(next).length > 0) return { ...manifest, scripts: next };
  return Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'scripts'));
}

function applyToManifest(
  manifest: Readonly<Record<string, unknown>>,
  changes: readonly DependencyChange[],
  edits: readonly ScriptEdit[] = [],
): Record<string, unknown> {
  const result = withScriptEdits(
    withRemovals(
      manifest,
      changes.filter((change) => change.action === 'removed'),
    ),
    edits,
  );
  for (const field of ['dependencies', 'devDependencies'] as const) {
    const added: Record<string, string> = {};
    for (const change of changes) {
      if (change.action === 'added' && change.field === field) added[change.name] = change.spec;
    }
    if (Object.keys(added).length === 0) continue;
    const existing = isRecord(result[field]) ? result[field] : {};
    result[field] = sortedIfSorted(existing, added);
  }
  return result;
}

type Manager = 'pnpm' | 'yarn' | 'npm' | 'bun';

const LOCKFILES: Readonly<Record<string, Manager>> = Object.freeze({
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'package-lock.json': 'npm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
});

async function packageManager(
  project: ProjectInfo,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Promise<Manager> {
  for (const [lockfile, manager] of Object.entries(LOCKFILES)) {
    if (await ports.fs.exists(join(project.cwd, lockfile))) return manager;
  }
  const declared = manifest['packageManager'];
  const name = typeof declared === 'string' ? declared.split('@')[0] : undefined;
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm';
}

async function cleanTsconfigs(
  project: ProjectInfo,
  removedTooling: readonly string[],
  ports: Ports,
): Promise<readonly ToolingChange[]> {
  if (removedTooling.length === 0) return [];
  const names = new Set(removedTooling);
  const tsconfigName = /^(tsconfig(\..+)?|jsconfig)\.json$/;
  const changes: ToolingChange[] = [];
  for (const file of [...(await ports.fs.list(project.cwd))].toSorted()) {
    if (!tsconfigName.test(file)) continue;
    const path = join(project.cwd, file);
    const text = await ports.fs.readText(path);
    const result = removeTsconfigPlugins(file, text, names);
    if (result.removed.length === 0) continue;
    await writeAtomic(ports, path, result.text);
    for (const name of result.removed) {
      changes.push({
        kind: 'tsconfig-plugin-removed',
        file,
        name,
        before: name,
        reason: 'compilerOptions.plugins entry of a removed package',
      });
    }
  }
  return changes;
}

async function writeManifest(
  path: string,
  text: string,
  parsed: Readonly<Record<string, unknown>>,
  plan: DependencyPlan,
  ports: Ports,
): Promise<void> {
  const edits = plan.scriptEdits ?? [];
  if (plan.changes.length === 0 && edits.length === 0) return;
  const next = JSON.stringify(applyToManifest(parsed, plan.changes, edits), null, indentOf(text));
  await writeAtomic(ports, path, text.endsWith('\n') ? `${next}\n` : next);
}

export async function applyDependencies(
  project: ProjectInfo,
  plan: DependencyPlan,
  ports: Ports,
): Promise<DependencyOutcome> {
  const path = join(project.cwd, plan.packageJsonPath);
  const text = await ports.fs.readText(path);
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) {
    return refuse(
      new ManifestShapeError({ message: `${plan.packageJsonPath} is not a JSON object` }),
    );
  }
  await writeManifest(path, text, parsed, plan, ports);
  const tooling = [
    ...(plan.tooling ?? []),
    ...(await cleanTsconfigs(project, plan.removedTooling ?? [], ports)),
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
  const result = await ports.exec.run(manager, ['install'], project.cwd);
  const failed = result.code !== 0;
  return {
    changes: plan.changes,
    ...toolingPart,
    installCode: result.code,
    installOutput: failed ? `${result.stdout}${result.stderr}`.trim() : '',
    exitCode: failed ? 7 : 0,
  };
}
