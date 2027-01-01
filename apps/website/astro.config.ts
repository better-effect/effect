import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import guide from '../../docs/site/nav/guide.json' with { type: 'json' };

export const SITE_URL = 'https://better-effect.website';
export const SITE_TITLE = 'better-effect';
export const REPOSITORY_URL = 'https://github.com/better-effect/effect';
export const RELEASES_FEED_URL = `${REPOSITORY_URL}/releases.atom`;

const LINT_RULES_ENTRY = { label: 'Lint rules', link: '/docs/rules/lint-rules/' };
const SIGNATURE_LANGUAGE = { dts: 'ts' };

export default defineConfig({
  site: SITE_URL,
  integrations: [
    starlight({
      title: SITE_TITLE,
      social: [
        { icon: 'github', label: 'GitHub repository', href: REPOSITORY_URL },
        { icon: 'rss', label: 'Releases (Atom feed)', href: RELEASES_FEED_URL },
      ],
      sidebar: [
        { label: 'Start here', items: [{ slug: 'docs' }] },
        ...guide.root.map(({ slug, title }) => ({ label: title, slug: `docs/${slug}` })),
        ...guide.sections.map((section) => ({
          label: section.title,
          items: section.pages.map(({ slug, title }) => ({ label: title, slug: `docs/${slug}` })),
        })),
        { label: 'Reference', items: [LINT_RULES_ENTRY] },
      ],
      expressiveCode: { shiki: { langAlias: SIGNATURE_LANGUAGE } },
    }),
  ],
});
