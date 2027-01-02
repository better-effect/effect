import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import type { BaseSchema, CollectionConfig } from 'astro/content/config';
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';
import { defineCollection } from 'astro:content';

const RULES_FOLDER = '../../docs/rules';
const RULES_FILE = 'lint-rules.md';
const PACKAGES_FOLDER = '../../packages';
const API_PAGES = '*/docs/*.md';

type DocsSchema = ReturnType<ReturnType<typeof docsSchema<never>>>;

export const collections: {
  docs: CollectionConfig<DocsSchema, Loader>;
  rules: CollectionConfig<DocsSchema, Loader>;
  apiPages: CollectionConfig<BaseSchema, Loader>;
} = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  rules: defineCollection({
    loader: glob({ base: RULES_FOLDER, pattern: RULES_FILE }),
    schema: docsSchema(),
  }),
  apiPages: defineCollection({
    loader: glob({
      base: PACKAGES_FOLDER,
      pattern: API_PAGES,
      generateId: ({ entry }) => entry,
    }),
  }),
};
