import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import guide from '../../../docs/site/nav/guide.json' with { type: 'json' };
import { buildSite, createSiteCopies, GUIDE_FILE } from './support/site-copy.ts';

type Guide = typeof guide;
type GuidePage = Guide['root'][number];

const BUILD_TIMEOUT_MS = 120_000;
const INTRODUCTION = 'docs/index.html';
const ROOT_PAGE_COUNT = 5;
const SECTION_COUNT = 18;
const PAGE_COUNT = 110;
const MISSING_SLUG = 'missing-guide-page';
const NESTED_MISSING_SLUG = 'concurrency/missing-nested-guide-page';
const LABEL_PROBE = 'Probe ';
const PROBED_DEFERRED = `link /docs/concurrency/deferred/ ${LABEL_PROBE}Deferred`;
const SIDEBAR = /<sl-sidebar-state-persist\b[^>]*>([\s\S]*?)<\/sl-sidebar-state-persist>/;
const SIDEBAR_TOKEN =
  /<a\b([^>]*)>([\s\S]*?)<\/a>|<span\b[^>]*\bclass="large(?:\s[^"]*)?"[^>]*>([^<]*)<\/span>|<\/details>/g;
const HREF = /\bhref="([^"]*)"/;
const CURRENT = /\baria-current="page"/;
const HEADING = /<h1[^>]*>([^<]*)<\/h1>/;
const TIP = /<p><strong>Migration tip<\/strong> — ([\s\S]*?)<\/p>/;
const SENTENCE = /\S[\s\S]*\.$/;
const TAG = /<[^>]*>/g;
const PINNED_HEADINGS: Readonly<Record<string, string>> = {
  batching: 'Batch remote calls',
  'concurrency/deferred': 'Resolve a promise later',
};
const PINNED_TIPS: Readonly<Record<string, string>> = {
  batching: 'batch and reuse answers with memo',
  'concurrency/deferred': 'Promise.withResolvers',
  'scheduling/using-schedules': 'bounded loop',
  'data-types/redacted': 'private field',
};

const copies = createSiteCopies('guide-');
let builtDir = '';

const pagesOf = (source: Guide): readonly GuidePage[] => [
  ...source.root,
  ...source.sections.flatMap((section) => section.pages),
];

const textOf = (html: string): string => html.replaceAll(TAG, '').trim();

const captured = (pattern: RegExp, html: string): string => pattern.exec(html)?.[1] ?? '';

const sidebarOf = (html: string): string => captured(SIDEBAR, html);

const rowOf = ([token, attributes, inner, group]: RegExpExecArray): string => {
  if (attributes !== undefined) {
    return `link ${captured(HREF, attributes)} ${textOf(inner ?? '')}`;
  }
  return token === '</details>' ? 'end' : `group ${group ?? ''}`;
};

const rowsOf = (html: string): readonly string[] =>
  [...sidebarOf(html).matchAll(SIDEBAR_TOKEN)].map(rowOf);

const currentHrefsOf = (html: string): readonly string[] =>
  [...sidebarOf(html).matchAll(SIDEBAR_TOKEN)]
    .map(([, attributes]) => attributes ?? '')
    .filter((attributes) => CURRENT.test(attributes))
    .map((attributes) => captured(HREF, attributes));

const linkRow = ({ slug, title }: GuidePage): string => `link /docs/${slug}/ ${title}`;

const groupRows = (label: string, links: readonly string[]): readonly string[] => [
  `group ${label}`,
  ...links,
  'end',
];

const expectedRows = (source: Guide): readonly string[] => [
  ...groupRows('Start here', ['link /docs/ Introduction']),
  ...source.root.map(linkRow),
  ...source.sections.flatMap((section) => groupRows(section.title, section.pages.map(linkRow))),
  ...groupRows('Reference', ['link /docs/rules/lint-rules/ Lint rules']),
];

const probed = <Entry extends { readonly title: string }>(entry: Entry): Entry => ({
  ...entry,
  title: `${LABEL_PROBE}${entry.title}`,
});

const reorderedGuide = (source: Guide): Guide => ({
  root: source.root.toReversed().map(probed),
  sections: source.sections
    .toReversed()
    .map((section) => probed({ ...section, pages: section.pages.toReversed() })),
});

const relabelledGuide = (source: Guide): Guide => ({
  root: source.root.map(probed),
  sections: source.sections.map((section) => ({
    ...probed(section),
    pages: section.pages.map(probed),
  })),
});

const withMissingNestedPage = (source: Guide): Guide => ({
  ...source,
  sections: source.sections.map((section) => {
    if (section.id !== 'concurrency') return section;
    return {
      ...section,
      pages: [...section.pages, { slug: NESTED_MISSING_SLUG, title: 'Missing nested guide page' }],
    };
  }),
});

const fileOf = (dir: string, slug: string): string => path.join(dir, 'docs', slug, 'index.html');

const builtPages = (): readonly { readonly slug: string; readonly html: string }[] =>
  pagesOf(guide).map(({ slug }) => ({ slug, html: readFileSync(fileOf(builtDir, slug), 'utf8') }));

const copyWithGuide = (changed: Guide): string => {
  const { root } = copies.copy();
  const guideFile = path.resolve(root, '../..', GUIDE_FILE);
  expect(existsSync(guideFile)).toBe(true);
  writeFileSync(guideFile, JSON.stringify(changed));
  return root;
};

beforeAll(async () => {
  const { root } = copies.copy();
  const built = path.join(root, 'dist');
  await buildSite(root, built);
  builtDir = built;
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  copies.removeAll();
});

describe('guide navigation', () => {
  it('[WGN-01] the sidebar lists the guide roots and sections in order between the kept groups', () => {
    expect(guide.root).toHaveLength(ROOT_PAGE_COUNT);
    expect(guide.sections).toHaveLength(SECTION_COUNT);
    expect(pagesOf(guide)).toHaveLength(PAGE_COUNT);
    const introduction = readFileSync(path.join(builtDir, INTRODUCTION), 'utf8');
    expect(rowsOf(introduction)).toStrictEqual(expectedRows(guide));
  });

  it('[WGN-02] every guide page has its own heading, a migration tip and one current link', () => {
    const missing = pagesOf(guide)
      .map(({ slug }) => slug)
      .filter((slug) => !existsSync(fileOf(builtDir, slug)));
    expect(missing).toStrictEqual([]);
    const pages = builtPages();
    const headings = pages.map(({ html }) => captured(HEADING, html).trim());
    expect(headings.filter((heading) => heading === '')).toStrictEqual([]);
    expect(new Set(headings).size).toBe(PAGE_COUNT);
    const pinned = pages.filter(({ slug }) => Object.hasOwn(PINNED_HEADINGS, slug));
    expect(
      Object.fromEntries(pinned.map(({ slug, html }) => [slug, captured(HEADING, html).trim()])),
    ).toStrictEqual(PINNED_HEADINGS);
    const tips = new Map(pages.map(({ slug, html }) => [slug, textOf(captured(TIP, html))]));
    expect([...tips].filter(([, tip]) => !SENTENCE.test(tip))).toStrictEqual([]);
    expect(
      Object.entries(PINNED_TIPS).filter(([slug, phrase]) => !tips.get(slug)?.includes(phrase)),
    ).toStrictEqual([]);
    expect(pages.map(({ html }) => currentHrefsOf(html))).toStrictEqual(
      pages.map(({ slug }) => [`/docs/${slug}/`]),
    );
  });

  it(
    '[WGN-03] a reordered and relabelled copy of the guide reorders and relabels the sidebar',
    async () => {
      const changed = reorderedGuide(guide);
      const root = copyWithGuide(changed);
      const built = path.join(root, 'dist');
      await buildSite(root, built);
      const introduction = readFileSync(path.join(built, INTRODUCTION), 'utf8');
      expect(rowsOf(introduction)).toStrictEqual(expectedRows(changed));
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    '[WGN-04] a guide entry without a page fails the build and names its slug',
    async () => {
      const root = copyWithGuide({
        ...guide,
        root: [...guide.root, { slug: MISSING_SLUG, title: 'Missing guide page' }],
      });
      await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(MISSING_SLUG);
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    '[WGN-3007-1] a labels-only copy relabels pages inside sections',
    async () => {
      const changed = relabelledGuide(guide);
      const root = copyWithGuide(changed);
      const built = path.join(root, 'dist');
      await buildSite(root, built);
      const rows = rowsOf(readFileSync(path.join(built, INTRODUCTION), 'utf8'));
      expect(rows).toContain(PROBED_DEFERRED);
      expect(rows).toStrictEqual(expectedRows(changed));
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    '[WGN-3007-2] a missing page inside a section fails the build and names its full slug',
    async () => {
      const changed = withMissingNestedPage(guide);
      expect(changed.root).toStrictEqual(guide.root);
      const nested = changed.sections.flatMap((section) =>
        section.id === 'concurrency' ? section.pages.map((page) => page.slug) : [],
      );
      expect(nested).toContain(NESTED_MISSING_SLUG);
      const root = copyWithGuide(changed);
      await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(NESTED_MISSING_SLUG);
    },
    BUILD_TIMEOUT_MS,
  );
});
