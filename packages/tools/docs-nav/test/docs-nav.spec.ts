import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { DocsNavError } from '../src/docs-nav-error.ts';
import type { NavOrder, NavPage, NavPaths } from '../src/docs-nav-model.ts';
import {
  checkNav,
  main,
  NAV_FILES,
  ORDER_FILE,
  TITLES_FILE,
  USAGE,
  writeNav,
} from '../src/docs-nav.ts';

const TEACHES = 'MARKETING SENTENCE never in nav';

const PATHS: NavPaths = { bundles: 'docs/conversion', site: 'docs/site' };

const CHECK_ARGS: readonly string[] = ['--bundles', PATHS.bundles, '--site', PATHS.site];

const siteFile = (name: string): string => `${PATHS.site}/${name}`;

const NAV_PATHS: readonly string[] = Object.values(NAV_FILES).map(siteFile);

const BUNDLE_NAMES: readonly string[] = [
  'P01-docs-v4.md',
  'P02-docs-v4.md',
  'P03-docs-v4.md',
  'P04-site-pages.md',
  'P05-docs-v3.md',
  'P06-blog.md',
];

interface Block {
  readonly source: string;
  readonly title: string;
  readonly upstream: string;
  readonly disposition: string;
}

const fileBlock = (row: Block): string =>
  [
    '---',
    `<!-- file: ${row.source} -->`,
    '',
    `# ${row.title} → better-effect`,
    '',
    `Upstream page: ${row.upstream}`,
    '',
    'What it teaches:',
    `- ${TEACHES}`,
    '',
    `Page disposition: ${row.disposition}`,
    '',
  ].join('\n');

const blogRow = (file: string, disposition: string): string =>
  `| \`${file}\` | ${disposition} | better-effect "Changelog" | reason |`;

const blogBundle = (rows: readonly string[]): string =>
  [
    '# Blog (P06) → better-effect',
    '',
    '| Path | Disposition | Target | Reason |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');

const orderOf = (
  root: readonly string[],
  sections: readonly { readonly id: string; readonly slugs: readonly string[] }[],
): NavOrder => ({
  pin: { repository: 'Effect-TS/website', commit: '460ba4da', effect: '4.2.0' },
  root,
  sections,
});

const pageOf = (slug: string, row: Block): NavPage => ({
  slug,
  title: row.title,
});

const tempDirs: string[] = [];

const write = (root: string, relative: string, content: string): void => {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
};

const repo = (
  bundles: Readonly<Record<string, string>>,
  order: NavOrder,
  titles: Readonly<Record<string, string>>,
): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-nav-'));
  tempDirs.push(root);
  for (const name of BUNDLE_NAMES) {
    write(root, `docs/conversion/${name}`, bundles[name] ?? '');
  }
  write(root, siteFile(ORDER_FILE), JSON.stringify(order));
  write(root, siteFile(TITLES_FILE), JSON.stringify(titles));
  return root;
};

const readText = (root: string, file: string): string =>
  readFileSync(path.join(root, file), 'utf8');

const readValue = (root: string, file: string): unknown => {
  const value: unknown = JSON.parse(readText(root, file));
  return value;
};

const readNav = (root: string): unknown => ({
  guide: readValue(root, siteFile(NAV_FILES.guide)),
  site: readValue(root, siteFile(NAV_FILES.site)),
  v3: readValue(root, siteFile(NAV_FILES.v3)),
  blog: readValue(root, siteFile(NAV_FILES.blog)),
});

const navBytes = (root: string): string => NAV_PATHS.map((file) => readText(root, file)).join('\0');

const WROTE: { readonly kind: 'ok'; readonly value: undefined } = { kind: 'ok', value: undefined };

const BASICS: Block = {
  source: 'web/content/docs/v4/error-management/basics.mdx.md',
  title: 'Basics',
  upstream: 'content/docs/v4/error-management/basics.mdx',
  disposition: 'keep',
};

const RETRYING: Block = {
  source: 'web/content/docs/v4/error-management/retrying.mdx.md',
  title: 'Retrying',
  upstream: 'content/docs/v4/error-management/retrying.mdx',
  disposition: 'merge into the retry page',
};

const ERROR_MANAGEMENT_ORDER: NavOrder = orderOf(
  [],
  [{ id: 'error-management', slugs: ['error-management/retrying', 'error-management/basics'] }],
);

const lineOf = (slug: string, row: Block): string => JSON.stringify(pageOf(slug, row));

const TWO_PAGES_GUIDE = [
  '{',
  '  "root": [],',
  '  "sections": [',
  '    {"id":"error-management","title":"Error Management","pages":[',
  `      ${lineOf('error-management/retrying', RETRYING)},`,
  `      ${lineOf('error-management/basics', BASICS)}`,
  '    ]}',
  '  ]',
  '}',
  '',
].join('\n');

const NO_PAGES = '[]\n';

const P01_BOTH = `${fileBlock(RETRYING)}\n${fileBlock(BASICS)}`;

describe('tools/docs-nav', () => {
  const capture = useConsoleCapture();

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[NV-01] writeNav writes the pages in the order of the section slugs, twice the same bytes', () => {
    const root = repo({ 'P01-docs-v4.md': P01_BOTH }, ERROR_MANAGEMENT_ORDER, {});
    expect(writeNav(root, PATHS)).toEqual(WROTE);
    expect(readText(root, siteFile(NAV_FILES.guide))).toBe(TWO_PAGES_GUIDE);
    expect(readText(root, siteFile(NAV_FILES.site))).toBe(NO_PAGES);
    expect(readText(root, siteFile(NAV_FILES.v3))).toBe(NO_PAGES);
    expect(readText(root, siteFile(NAV_FILES.blog))).toBe(NO_PAGES);
    const first = navBytes(root);
    expect(writeNav(root, PATHS)).toEqual(WROTE);
    expect(navBytes(root)).toBe(first);
  });

  it('[NV-02] checkNav after a write reports no findings and the check exits 0', () => {
    const root = repo({ 'P01-docs-v4.md': P01_BOTH }, ERROR_MANAGEMENT_ORDER, {});
    expect(writeNav(root, PATHS)).toEqual(WROTE);
    expect(checkNav(root, PATHS)).toEqual({ kind: 'ok', value: [] });
    expect(main(CHECK_ARGS, root)).toBe(0);
  });

  it('[NV-14] [regression] a guide file that lacks a page or holds a page with no row is stale', () => {
    const root = repo({ 'P01-docs-v4.md': P01_BOTH }, ERROR_MANAGEMENT_ORDER, {});
    expect(writeNav(root, PATHS)).toEqual(WROTE);
    const guide = siteFile(NAV_FILES.guide);
    const retrying = `      ${lineOf('error-management/retrying', RETRYING)},\n`;
    const extra = `      ${JSON.stringify({ slug: 'error-management/extra', title: 'Extra' })},\n`;
    for (const text of [
      TWO_PAGES_GUIDE.replace(retrying, ''),
      TWO_PAGES_GUIDE.replace(retrying, `${retrying}${extra}`),
    ]) {
      write(root, guide, text);
      expect(checkNav(root, PATHS)).toEqual({
        kind: 'ok',
        value: [`${guide} is stale: run pnpm nx run tools:docs-nav`],
      });
      expect(main(CHECK_ARGS, root)).toBe(1);
    }
  });

  it('[NV-03] a page whose slug is missing from the order table fails and writes nothing', () => {
    const root = repo(
      { 'P01-docs-v4.md': P01_BOTH },
      orderOf([], [{ id: 'error-management', slugs: ['error-management/basics'] }]),
      {},
    );
    const answer = writeNav(root, PATHS);
    expect(answer.kind).toBe('failure');
    if (answer.kind === 'failure') {
      expect(answer.error.message).toBe(
        'error-management/retrying is missing from docs/site/nav-order.json',
      );
    }
    expect(NAV_PATHS.some((file) => existsSync(path.join(root, file)))).toBe(false);
  });

  it('[NV-04] an order-table slug that no page has fails and writes nothing', () => {
    const root = repo(
      { 'P01-docs-v4.md': P01_BOTH },
      orderOf(
        [],
        [
          {
            id: 'error-management',
            slugs: [
              'error-management/retrying',
              'error-management/basics',
              'error-management/extra',
            ],
          },
        ],
      ),
      {},
    );
    const answer = writeNav(root, PATHS);
    expect(answer.kind).toBe('failure');
    if (answer.kind === 'failure') {
      expect(answer.error.message).toBe(
        'docs/site/nav-order.json lists error-management/extra, which no page of P01-P03 has',
      );
    }
    expect(NAV_PATHS.some((file) => existsSync(path.join(root, file)))).toBe(false);
  });

  it('[NV-05] a root without the conversion directory returns 2 and names it', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'docs-nav-empty-'));
    tempDirs.push(root);
    expect(main(CHECK_ARGS, root)).toBe(2);
    expect(capture.errors.join('\n')).toContain('docs/conversion');
  });

  it('[NV-06] a blog row without a path fails naming the bundle and the row', () => {
    const root = repo(
      { 'P06-blog.md': blogBundle(['|  | platform-note | target | reason |']) },
      orderOf([], []),
      {},
    );
    expect(main(CHECK_ARGS, root)).toBe(2);
    const errors = capture.errors.join('\n');
    expect(errors).toContain('P06-blog.md');
    expect(errors).toMatch(/1/);
  });

  it('[NV-07] two rows of one bundle with one slug fail naming both sources and write nothing', () => {
    const root = repo(
      {
        'P04-site-pages.md': `${fileBlock({
          source: 'web/pages/rss.xml.ts.md',
          title: 'RSS',
          upstream: 'pages/rss.xml.ts',
          disposition: 'keep',
        })}\n${fileBlock({
          source: 'web/pages/rss.xml.mdx.md',
          title: 'RSS pages',
          upstream: 'pages/rss.xml.mdx',
          disposition: 'keep',
        })}`,
      },
      orderOf([], []),
      {},
    );
    const answer = writeNav(root, PATHS);
    expect(answer.kind).toBe('failure');
    if (answer.kind === 'failure') {
      expect(answer.error).toBeInstanceOf(DocsNavError);
      expect(answer.error.message).toBe(
        'P04-site-pages.md: slug pages/rss.xml is built from both web/pages/rss.xml.ts.md and web/pages/rss.xml.mdx.md',
      );
    }
    expect(NAV_PATHS.some((file) => existsSync(path.join(root, file)))).toBe(false);
  });

  it('[NV-09] the title comes from the heading, the override table wins, and the body text stays out', () => {
    const cache: Block = {
      source: 'web/content/docs/v4/caching/cache.mdx.md',
      title: 'Cache',
      upstream: 'content/docs/v4/caching/cache.mdx',
      disposition: 'keep',
    };
    const cachingOrder: NavOrder = orderOf([], [{ id: 'caching', slugs: ['caching/cache'] }]);
    const headed = repo({ 'P01-docs-v4.md': fileBlock(cache) }, cachingOrder, {});
    expect(writeNav(headed, PATHS)).toEqual(WROTE);
    expect(readNav(headed)).toEqual({
      guide: {
        root: [],
        sections: [{ id: 'caching', title: 'Caching', pages: [pageOf('caching/cache', cache)] }],
      },
      site: [],
      v3: [],
      blog: [],
    });
    expect(navBytes(headed)).not.toContain(TEACHES);
    const overridden = repo({ 'P01-docs-v4.md': fileBlock(cache) }, cachingOrder, {
      'caching/cache': 'Memo',
    });
    expect(writeNav(overridden, PATHS)).toEqual(WROTE);
    expect(readNav(overridden)).toEqual({
      guide: {
        root: [],
        sections: [
          {
            id: 'caching',
            title: 'Caching',
            pages: [{ slug: 'caching/cache', title: 'Memo' }],
          },
        ],
      },
      site: [],
      v3: [],
      blog: [],
    });
  });

  it('[NV-10] one row of each bundle form yields the fields of the table', () => {
    const install: Block = {
      source: 'web/content/docs/v4/onboarding/install.mdx.md',
      title: 'Install',
      upstream: 'content/docs/v4/onboarding/install.mdx',
      disposition: 'keep',
    };
    const zio: Block = {
      source: 'web/content/docs/v3/additional-resources/coming-from-zio.mdx.md',
      title: 'Coming from Zio',
      upstream: 'content/docs/v3/additional-resources/coming-from-zio.mdx',
      disposition: 'keep',
    };
    const notFound: Block = {
      source: 'web/pages/404.astro.md',
      title: '404',
      upstream: 'pages/404.astro',
      disposition: 'keep',
    };
    const onboardingGroups: Block = {
      source: 'web/content/docs/onboarding-groups.json.md',
      title: 'Onboarding groups',
      upstream: 'content/docs/onboarding-groups.json',
      disposition: 'keep',
    };
    const voteData: Block = {
      source: 'web/pages/module-of-the-week/vote-data.json.ts.md',
      title: 'Vote data',
      upstream: 'pages/module-of-the-week/vote-data.json.ts',
      disposition: 'keep',
    };
    const ogImage: Block = {
      source: 'web/pages/og/[...slug].png.ts.md',
      title: 'Open Graph image',
      upstream: 'pages/og/[...slug].png.ts',
      disposition: 'keep',
    };
    const search: Block = {
      source: 'web/pages/api/search.ts.md',
      title: 'Search',
      upstream: 'pages/api/search.ts',
      disposition: 'keep',
    };
    const rss: Block = {
      source: 'web/pages/rss.xml.ts.md',
      title: 'RSS',
      upstream: 'pages/rss.xml.ts',
      disposition: 'keep',
    };
    const myths: Block = {
      source: 'web/pages/myths.mdx.md',
      title: 'Myths',
      upstream: 'pages/myths.mdx',
      disposition: 'keep',
    };
    const root = repo(
      {
        'P01-docs-v4.md': fileBlock(install),
        'P04-site-pages.md': [notFound, onboardingGroups, voteData, ogImage, search, rss, myths]
          .map(fileBlock)
          .join('\n'),
        'P05-docs-v3.md': fileBlock(zio),
        'P06-blog.md': blogBundle([blogRow('releases/effect/3.0.mdx', 'platform-note')]),
      },
      orderOf([], [{ id: 'onboarding', slugs: ['onboarding/install'] }]),
      {},
    );
    expect(writeNav(root, PATHS)).toEqual(WROTE);
    expect(readNav(root)).toEqual({
      guide: {
        root: [],
        sections: [
          { id: 'onboarding', title: 'Onboarding', pages: [pageOf('onboarding/install', install)] },
        ],
      },
      site: [
        pageOf('pages/404', notFound),
        pageOf('content/docs/onboarding-groups', onboardingGroups),
        pageOf('pages/module-of-the-week/vote-data.json', voteData),
        pageOf('pages/og/[...slug].png', ogImage),
        pageOf('pages/api/search', search),
        pageOf('pages/rss.xml', rss),
        pageOf('pages/myths', myths),
      ],
      v3: [pageOf('additional-resources/coming-from-zio', zio)],
      blog: [
        {
          slug: 'releases/effect/3.0',
          title: '3.0',
        },
      ],
    });
  });

  it('[NV-13] a missing folder option or an unknown word returns 2 and prints the usage line', () => {
    for (const args of [[], ['--bundles', PATHS.bundles], [...CHECK_ARGS, '--fix']]) {
      expect(main(args, tmpdir())).toBe(2);
    }
    expect(capture.errors).toEqual([USAGE, USAGE, USAGE]);
  });
});
