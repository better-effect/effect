import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_SEE_LINK_RESOLVES_OPTIONS } from './see-link-resolves/options.ts';

export const seeLinkResolvesRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'see-link-resolves',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            publicExports: {
              type: 'object',
              additionalProperties: { type: 'array', items: { type: 'string' } },
            },
            pagePaths: { type: 'array', items: { type: 'string' } },
            docsOrigin: { type: 'string' },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a @see link of a public-export doc comment that is not a page URL of the docs site or has no page.',
      },
      messages: {
        seeLinkMalformed:
          'This @see link is not a page URL of the docs site: {{link}}. Fix: Write "@see {{origin}}/api/<package>/<export>" with https, that origin, no query, no fragment and no trailing slash',
        seeLinkDead:
          'This @see link points to a doc page that does not exist: {{link}}. Fix: Create the page with "pnpm nx run tools:doc-pages -- --package <folder>", or correct the package or export name in the link',
      },
    },
    defaultOptions: [DEFAULT_SEE_LINK_RESOLVES_OPTIONS],
    createOnce: () => notImplemented(),
  }),
);
