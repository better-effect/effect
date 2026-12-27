import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import {
  checkScript,
  readRepoFile,
  stepsOf,
  targetsOfStep,
  workflow,
} from './support/ci-workflow-test-support.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGE_NAME = '@better-effect/tools-api-spec-types';
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/tools/api-spec-types');
const TARGET = 'api-spec-types';
const STEP_NAME = 'API spec types (pnpm nx run-many -t api-spec-types -p tools)';
const EXACT = /^\d+\.\d+\.\d+$/u;
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/u;
const DEPENDENCY_SECTIONS: readonly string[] = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]);

function catalog(): ReadonlyMap<string, string> {
  const block = /^catalog:\n((?: {2}.*\n)+)/m.exec(readRepoFile('pnpm-workspace.yaml'))?.[1] ?? '';
  const entries = [...block.matchAll(/^ {2}'?([^':\n]+)'?: *'?([^'\n]+?)'?$/gm)];
  return new Map(entries.map(([, name = '', version = '']) => [name, version]));
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function versionsOf(section: unknown, pins: ReadonlyMap<string, string>): readonly string[] {
  if (!isRecord(section)) return [];
  return Object.entries(section).flatMap(([name, value]) => {
    if (typeof value !== 'string') return [`not a string: ${name}`];
    if (value === 'workspace:*') return [];
    if (!value.startsWith('catalog:')) return [value];
    const key = value === 'catalog:' ? name : value.slice('catalog:'.length);
    return [pins.get(key) ?? `no catalog entry: ${key}`];
  });
}

function checkTargets(): readonly string[] {
  return CHECK_TARGETS.exec(checkScript())?.[1]?.split(',') ?? [];
}

function toolTarget(name: string): unknown {
  const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
  if (!isRecord(project)) return undefined;
  const targets = project['targets'];
  if (!isRecord(targets)) return undefined;
  return targets[name];
}

function sourceFiles(directory: string): readonly string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

function publishedManifests(): readonly (readonly [string, unknown])[] {
  const folder = path.join(REPO_ROOT, 'packages');
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    const file = path.join(folder, entry.name, 'package.json');
    if (!existsSync(file)) return [];
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isRecord(parsed) || parsed['private'] === true) return [];
    const name = parsed['name'];
    return [[typeof name === 'string' ? name : entry.name, parsed]];
  });
}

describe('api spec types package', () => {
  it('[APT-11] the manifest is private, and each third-party version is exact after the catalog is resolved (valid) [regression]', () => {
    const manifest: unknown = JSON.parse(
      readRepoFile('packages/tools/api-spec-types/package.json'),
    );
    expect(field(manifest, 'private')).toBe(true);
    expect(field(manifest, 'name')).toBe(PACKAGE_NAME);
    const pins = catalog();
    const versions = [
      ...versionsOf(field(manifest, 'dependencies'), pins),
      ...versionsOf(field(manifest, 'devDependencies'), pins),
    ];
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((version) => !EXACT.test(version))).toStrictEqual([]);
  });

  it('[APT-12] pnpm check, an unconditional CI step and tools/project.json name the target api-spec-types, and the target runs nx run tools-api-spec-types:run with --excludeTaskDependencies (valid)', () => {
    const targets = checkTargets();
    expect(targets[targets.indexOf('doc-samples') + 1]).toBe(TARGET);
    const steps = stepsOf(workflow()).filter(
      (step) => step.enforced && targetsOfStep(step).includes(TARGET),
    );
    expect(steps.map((step) => step.name)).toStrictEqual([STEP_NAME]);
    expect(toolTarget(TARGET)).toStrictEqual({
      cache: false,
      dependsOn: [{ projects: ['kernel', 'core'], target: 'build' }],
      executor: 'nx:run-commands',
      options: {
        command: 'nx run tools-api-spec-types:run',
        args: '--excludeTaskDependencies --output-style=static',
      },
    });
  });

  it('[APT-13] no published package lists the new package (valid) [regression]', () => {
    const published = publishedManifests();
    expect(published.length).toBeGreaterThan(0);
    const listed = published.filter(([, manifest]) =>
      DEPENDENCY_SECTIONS.some((section) => {
        const value = field(manifest, section);
        return isRecord(value) && Object.keys(value).includes(PACKAGE_NAME);
      }),
    );
    expect(listed.map(([name]) => name)).toStrictEqual([]);
  });

  it('[APT-16] no source of the package names notImplemented (exceptional)', () => {
    const sources = sourceFiles(path.join(PACKAGE_ROOT, 'src'));
    expect(sources.length).toBeGreaterThan(0);
    const stubs = sources.filter((file) => readFileSync(file, 'utf8').includes('notImplemented'));
    expect(stubs.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });
});
