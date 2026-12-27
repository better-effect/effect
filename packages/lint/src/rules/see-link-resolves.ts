import { messagesOf } from '../catalogue.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isDocBlock, seeValuesOf } from './no-comments/doc-shape.ts';
import { attachedDocStarts, publicNamesOf } from './no-comments/public-names.ts';
import { DEFAULT_SEE_LINK_RESOLVES_OPTIONS } from './see-link-resolves/options.ts';
import type { SeeLinkResolvesOptions } from './see-link-resolves/options.ts';
import { originOf, verdictOf } from './see-link-resolves/judge.ts';

interface Finding {
  readonly messageId: 'seeLinkMalformed' | 'seeLinkDead';
  readonly data: Readonly<Record<string, string>>;
}

function findingOf(
  link: string,
  origin: string | undefined,
  docsOrigin: string,
  pages: ReadonlySet<string>,
): Finding | undefined {
  const verdict = verdictOf(link, origin, pages);
  if (verdict === 'malformed') {
    return { messageId: 'seeLinkMalformed', data: { link, origin: docsOrigin } };
  }
  return verdict === 'dead' ? { messageId: 'seeLinkDead', data: { link } } : undefined;
}

function findingsOf(
  value: string,
  origin: string | undefined,
  docsOrigin: string,
  pages: ReadonlySet<string>,
): readonly Finding[] {
  return seeValuesOf(value).flatMap((link) => {
    const found = findingOf(link, origin, docsOrigin, pages);
    return found === undefined ? [] : [found];
  });
}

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
      messages: messagesOf('see-link-resolves'),
    },
    defaultOptions: [DEFAULT_SEE_LINK_RESOLVES_OPTIONS],
    createOnce: (context) => {
      let names: ReadonlySet<string> = new Set();
      let pages: ReadonlySet<string> = new Set();
      let docsOrigin = DEFAULT_SEE_LINK_RESOLVES_OPTIONS.docsOrigin;
      return {
        before(): void {
          const [options] = readOptions<readonly [SeeLinkResolvesOptions]>(context, [
            DEFAULT_SEE_LINK_RESOLVES_OPTIONS,
          ]);
          names = publicNamesOf(options, context.filename);
          pages = new Set(options.pagePaths);
          docsOrigin = options.docsOrigin;
        },
        Program(program): void {
          const { sourceCode } = context;
          const origin = originOf(docsOrigin);
          const starts = attachedDocStarts(program, sourceCode, names);
          for (const comment of sourceCode.getAllComments()) {
            if (!isDocBlock(comment) || !starts.has(comment.range[0])) continue;
            const loc = {
              start: sourceCode.getLocFromIndex(comment.range[0]),
              end: sourceCode.getLocFromIndex(comment.range[1]),
            };
            for (const found of findingsOf(comment.value, origin, docsOrigin, pages)) {
              context.report({ loc, ...found });
            }
          }
        },
      };
    },
  }),
);
