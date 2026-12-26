import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from '@rstest/core';
import { isRecord } from './support/json-read.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TARGET = path.join(ROOT, 'packages/cli/project.json');
const ENTRY = 'packages/cli/src/check/effect-deny.ts';
const BUNDLE = path.join(ROOT, 'tools/gates/effect-deny.mjs');
const SPEC = 'packages/cli/test/effect-deny-bundle.spec.ts';
const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'effect-deny-bundle-'));
  dirs.push(dir);
  return dir;
}

function targetCommand(): string | undefined {
  const project: unknown = JSON.parse(readFileSync(TARGET, 'utf8'));
  if (!isRecord(project) || !isRecord(project['targets'])) return undefined;
  const target = project['targets']['effect-deny-bundle'];
  if (!isRecord(target) || !isRecord(target['options'])) return undefined;
  const command = target['options']['command'];
  return typeof command === 'string' ? command : undefined;
}

function targetConfig():
  | { readonly executor?: unknown; readonly cache?: unknown; readonly command?: string }
  | undefined {
  const project: unknown = JSON.parse(readFileSync(TARGET, 'utf8'));
  if (!isRecord(project) || !isRecord(project['targets'])) return undefined;
  const target = project['targets']['effect-deny-bundle'];
  if (!isRecord(target)) return undefined;
  const options = target['options'];
  const command = isRecord(options) ? options['command'] : undefined;
  const config = { executor: target['executor'], cache: target['cache'] };
  return typeof command === 'string' ? { ...config, command } : config;
}

function buildFreshBundle(): string {
  const command = targetCommand();
  if (command === undefined) {
    const empty = path.join(tempDir(), 'effect-deny.mjs');
    writeFileSync(empty, '');
    return empty;
  }
  const parts = command.split(/\s+/u);
  const esbuildAt = parts.indexOf('esbuild');
  if (esbuildAt < 0) {
    const empty = path.join(tempDir(), 'effect-deny.mjs');
    writeFileSync(empty, '');
    return empty;
  }
  const outfile = path.join(tempDir(), 'effect-deny.mjs');
  const args = parts
    .slice(esbuildAt + 1)
    .map((part) => (part.startsWith('--outfile=') ? `--outfile=${outfile}` : part));
  const result = spawnSync('pnpm', ['exec', 'esbuild', ...args], { cwd: ROOT, encoding: 'utf8' });
  expect(result.status).toBe(0);
  return outfile;
}

function imports(file: string): readonly string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/\bfrom\s+["']([^"']+)["']/gu)].map((match) => match[1] ?? '');
}

describe('cli/effect-deny bundle', () => {
  it('[EDB-01] fresh and committed bundles import only node modules', () => {
    const fresh = buildFreshBundle();
    for (const file of [fresh, BUNDLE]) {
      const specifiers = imports(file);
      expect(specifiers.length).toBeGreaterThan(0);
      expect(specifiers.every((specifier) => specifier.startsWith('node:'))).toBe(true);
    }
  });

  it('[EDB-02] the committed bundle matches a fresh build', () => {
    const fresh = buildFreshBundle();
    const same = readFileSync(fresh).equals(readFileSync(BUNDLE));
    expect(
      same,
      'tools/gates/effect-deny.mjs differs; run pnpm nx run cli:effect-deny-bundle',
    ).toBe(true);
  });

  it('[EDB-03] the Nx target uses the pinned local esbuild options and does not cache', () => {
    const target = targetConfig();
    expect(target?.executor).toBe('nx:run-commands');
    expect(target?.cache).toBe(false);
    expect(target?.command).toMatch(
      /^esbuild packages\/cli\/src\/check\/effect-deny\.ts .*--bundle .*--platform=node .*--format=esm .*--target=node24 .*--conditions=@better-effect\/source .*--outfile=tools\/gates\/effect-deny\.mjs$/u,
    );
  });

  it('[EDB-04] marks the generated bundle and its formatting exception with this spec as the gate', () => {
    const attributes = readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
    const line = attributes
      .split('\n')
      .find((row) => row.startsWith('tools/gates/effect-deny.mjs '));
    expect(line).toContain('linguist-generated=true');
    expect(line).toContain('generator=nx:effect-deny-bundle');
    expect(line).toContain(`gate=spec:${SPEC}`);
    const formatting: unknown = JSON.parse(readFileSync(path.join(ROOT, '.oxfmtrc.json'), 'utf8'));
    expect(
      isRecord(formatting) &&
        Array.isArray(formatting['ignorePatterns']) &&
        formatting['ignorePatterns'].includes('tools/gates/effect-deny.mjs'),
    ).toBe(true);
    expect(ENTRY).toBe('packages/cli/src/check/effect-deny.ts');
  });
});
