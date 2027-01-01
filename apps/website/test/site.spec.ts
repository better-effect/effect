import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const SITE = 'https://better-effect.website';
const STARLIGHT = '@astrojs/starlight';
const BROKEN_PAGE = '---\ndescription: A page whose frontmatter lacks its heading.\n---\n\nText.\n';

const copies = createSiteCopies('ws-');

afterAll(() => {
  copies.removeAll();
});

describe('website bootstrap', () => {
  it('[WS-01] [regression] the site config names the domain and mounts Starlight (valid)', async () => {
    const config = (await import('../astro.config.ts')).default;
    const integrations = config.integrations ?? [];
    const starlight = integrations.filter(
      (integration) =>
        typeof integration === 'object' &&
        integration !== null &&
        !Array.isArray(integration) &&
        'name' in integration &&
        integration.name === STARLIGHT,
    );
    expect(config.site).toBe(SITE);
    expect(starlight).toHaveLength(1);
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
