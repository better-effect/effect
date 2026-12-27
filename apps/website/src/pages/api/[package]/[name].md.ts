import type { APIRoute } from 'astro';
import { AstroError } from 'astro/errors';
import { getCollection, render } from 'astro:content';
import type { CollectionEntry } from 'astro:content';

const MISSING_PAGES_MESSAGE = 'The API pages have no source: packages/*/docs/*.md matches no file.';
const MARKDOWN_TYPE = 'text/markdown; charset=utf-8';
const EXAMPLES_HEADING = 'Examples';

interface PagePath {
  readonly params: { readonly package: string; readonly name: string };
  readonly props: { readonly text: string };
}

type ApiPage = CollectionEntry<'apiPages'>;

const namesOf = async (page: ApiPage): Promise<readonly string[]> => {
  const { headings } = await render(page);
  const names = headings.map((heading) => heading.text);
  const end = Math.max(0, names.indexOf(EXAMPLES_HEADING));
  return [...new Set(names.slice(0, end))];
};

const pathsOf = async (page: ApiPage): Promise<readonly PagePath[]> => {
  const [folder = ''] = page.id.split('/');
  const text = `${page.body ?? ''}\n`;
  const names = await namesOf(page);
  return names.map((name) => ({ params: { package: folder, name }, props: { text } }));
};

export async function getStaticPaths(): Promise<PagePath[]> {
  const pages = await getCollection('apiPages');
  if (pages.length === 0) return Promise.reject<PagePath[]>(new AstroError(MISSING_PAGES_MESSAGE));
  const paths = await Promise.all(pages.map(async (page) => pathsOf(page)));
  return paths.flat();
}

export const GET: APIRoute<PagePath['props']> = ({ props }) =>
  new Response(props.text, { headers: { 'content-type': MARKDOWN_TYPE } });
