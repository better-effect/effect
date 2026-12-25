import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const CONFIG = '../astro.config.ts';
const SITE = 'https://better-effect.website';
const STARLIGHT = '@astrojs/starlight';
const BROKEN_PAGE = '---\ndescription: A page whose frontmatter lacks its heading.\n---\n\nText.\n';

const copies = createSiteCopies('ws-');

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function property(value: unknown, key: string): unknown {
  return isRecord(value) ? Reflect.get(value, key) : undefined;
}

afterAll(() => {
  copies.removeAll();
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
    const { root } = copies.copy();
    const outDir = path.join(root, 'dist');
    await buildSite(root, outDir);
    const home = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(/<title>([^<]*)<\/title>/.exec(home)?.[1]).toContain('better-effect');
    expect(existsSync(path.join(outDir, '404.html'))).toBe(true);
    expect(existsSync(path.join(outDir, 'sitemap-index.xml'))).toBe(true);
  });

  it('[WS-03] a page without a title fails the build (exceptional)', async () => {
    const { root } = copies.copy();
    writeFileSync(path.join(root, 'src/content/docs/broken.md'), BROKEN_PAGE);
    await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(/broken[\s\S]*title/);
  });
});
