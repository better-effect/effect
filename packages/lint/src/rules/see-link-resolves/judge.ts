import { isHTTPSLink } from '../no-comments/links.ts';

export const API_PATH_SHAPE = Object.freeze(/^\/api\/[\w$-]+\/[\w$-]+$/);

export type LinkVerdict = 'resolves' | 'malformed' | 'dead';

export function originOf(docsOrigin: string): string | undefined {
  return URL.canParse(docsOrigin) ? new URL(docsOrigin).origin : undefined;
}

function isPageURL(url: URL, origin: string | undefined): boolean {
  return (
    url.origin === origin &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '' &&
    API_PATH_SHAPE.test(url.pathname)
  );
}

export function verdictOf(
  link: string,
  origin: string | undefined,
  pages: ReadonlySet<string>,
): LinkVerdict {
  if (!isHTTPSLink(link)) return 'malformed';
  const url = new URL(link);
  if (!isPageURL(url, origin)) return 'malformed';
  return pages.has(url.pathname) ? 'resolves' : 'dead';
}
