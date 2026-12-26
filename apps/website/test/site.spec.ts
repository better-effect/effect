import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const CONFIG = '../astro.config.ts';
const SITE = 'https://better-effect.website';
const STARLIGHT = '@astrojs/starlight';
const INTEGRATIONS: readonly string[] = [
  '@astrojs/mdx',
  '@astrojs/sitemap',
  'astro-expressive-code',
  'better-effect-search-index',
];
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
  it('[WS-01] the site config names the domain and mounts MDX, the sitemap, code blocks and the search index, not Starlight (valid)', async () => {
    const loaded: unknown = await import(CONFIG);
    const config = property(loaded, 'default');
    const integrations = property(config, 'integrations');
    const names = Array.isArray(integrations)
      ? integrations.map((integration: unknown) => property(integration, 'name'))
      : [];
    expect(property(config, 'site')).toBe(SITE);
    for (const integration of INTEGRATIONS) {
      const mounted = names.filter((name) => name === integration);
      expect(mounted, integration).toHaveLength(1);
    }
    expect(names).not.toContain(STARLIGHT);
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
