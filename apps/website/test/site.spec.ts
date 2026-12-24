import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP = path.join(ROOT, '.tmp');
const ASTRO = 'astro';
const CONFIG = '../astro.config.ts';
const SITE = 'https://better-effect.website';
const STARLIGHT = '@astrojs/starlight';
const PROJECT_ENTRIES: readonly string[] = [
  'astro.config.ts',
  'tsconfig.json',
  'src',
  'package.json',
];
const BROKEN_PAGE = '---\ndescription: A page whose frontmatter lacks its heading.\n---\n\nText.\n';

type Build = (config: {
  readonly root: string;
  readonly outDir: string;
  readonly logLevel: 'error';
}) => Promise<unknown>;

const created: string[] = [];

function tempDir(): string {
  mkdirSync(TMP, { recursive: true });
  const directory = mkdtempSync(path.join(TMP, 'ws-'));
  created.push(directory);
  return directory;
}

function copyProject(to: string): void {
  for (const name of PROJECT_ENTRIES) {
    cpSync(path.join(ROOT, name), path.join(to, name), { recursive: true });
  }
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function property(value: unknown, key: string): unknown {
  return isRecord(value) ? Reflect.get(value, key) : undefined;
}

function isBuild(value: unknown): value is Build {
  return typeof value === 'function';
}

async function buildSite(root: string, outDir: string): Promise<void> {
  const astro: unknown = await import(ASTRO);
  const build = property(astro, 'build');
  if (!isBuild(build)) return Promise.reject(new Error('astro exports no build function'));
  await build({ root, outDir, logLevel: 'error' });
}

afterAll(() => {
  for (const directory of created) rmSync(directory, { recursive: true, force: true });
});

describe('website bootstrap', () => {
  it('[WS-01] the site config names the domain and mounts Starlight (valid)', async () => {
    const loaded: unknown = await import(CONFIG);
    const config = property(loaded, 'default');
    const integrations = property(config, 'integrations');
    const names = Array.isArray(integrations)
      ? integrations.map((integration: unknown) => property(integration, 'name'))
      : [];
    expect(property(config, 'site')).toBe(SITE);
    expect(names.filter((name) => name === STARLIGHT)).toHaveLength(1);
  });

  it('[WS-02] the site builds a home page, a 404 page and a sitemap (valid)', async () => {
    const copy = tempDir();
    copyProject(copy);
    const outDir = path.join(copy, 'dist');
    await buildSite(copy, outDir);
    const home = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(/<title>([^<]*)<\/title>/.exec(home)?.[1]).toContain('better-effect');
    expect(existsSync(path.join(outDir, '404.html'))).toBe(true);
    expect(existsSync(path.join(outDir, 'sitemap-index.xml'))).toBe(true);
  });

  it('[WS-03] a page without a title fails the build (exceptional)', async () => {
    const copy = tempDir();
    copyProject(copy);
    writeFileSync(path.join(copy, 'src/content/docs/broken.md'), BROKEN_PAGE);
    await expect(buildSite(copy, path.join(copy, 'dist'))).rejects.toThrow(/broken[\s\S]*title/);
  });
});
