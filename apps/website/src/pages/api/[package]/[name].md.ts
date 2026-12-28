import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { APIRoute } from 'astro';
import { AstroError } from 'astro/errors';
import { root } from 'astro:config/server';
import { getCollection } from 'astro:content';
import type { CollectionEntry } from 'astro:content';

const MISSING_PAGES_MESSAGE = 'The API pages have no source: packages/*/docs/*.md matches no file.';
const MARKDOWN_TYPE = 'text/markdown; charset=utf-8';
const EXAMPLES_HEADING = '## Examples';
const PAGE_TITLE = /^# ([A-Za-z_$][A-Za-z0-9_$]*)$/u;
const EXPORT_HEADING = /^## `([A-Za-z_$][A-Za-z0-9_$]*)`$/u;
const SIGNATURE_START = /^(`{3,})dts$/u;

interface PagePath {
  readonly params: { readonly package: string; readonly name: string };
  readonly props: { readonly bytes: Uint8Array<ArrayBuffer> };
}

type ApiPage = CollectionEntry<'apiPages'>;

const signatureFenceAt = (lines: readonly string[], index: number): string | undefined => {
  const fence = SIGNATURE_START.exec(lines[index] ?? '')?.[1];
  const closes = lines.slice(index + 1).some((line) => line.trim() === fence);
  return closes ? fence : undefined;
};

const namesOf = (text: string): readonly string[] => {
  const [first = '', ...lines] = text.split(/\r?\n/u);
  const title = PAGE_TITLE.exec(first)?.[1];
  if (title === undefined) return [];
  const names = new Set([title]);
  let fence: string | undefined;
  for (const [index, line] of lines.entries()) {
    if (fence !== undefined) {
      if (line.trim() === fence) fence = undefined;
    } else {
      if (line === EXAMPLES_HEADING) return [...names];
      fence = signatureFenceAt(lines, index);
      const name = EXPORT_HEADING.exec(line)?.[1];
      if (name !== undefined) names.add(name);
    }
  }
  return [];
};

const pathsOf = async ({ id, filePath }: ApiPage): Promise<readonly PagePath[]> => {
  if (filePath === undefined) {
    return Promise.reject<readonly PagePath[]>(new AstroError(`Missing source path for ${id}`));
  }
  const [folder = ''] = id.split('/');
  const source = await readFile(resolve(fileURLToPath(root), filePath));
  const names = namesOf(source.toString('utf8'));
  const bytes = new Uint8Array(source);
  return names.map((name) => ({ params: { package: folder, name }, props: { bytes } }));
};

export async function getStaticPaths(): Promise<PagePath[]> {
  const pages = await getCollection('apiPages');
  if (pages.length === 0) return Promise.reject<PagePath[]>(new AstroError(MISSING_PAGES_MESSAGE));
  const paths = await Promise.all(pages.map(async (page) => pathsOf(page)));
  return paths.flat();
}

export const GET: APIRoute<PagePath['props']> = ({ props }) =>
  new Response(props.bytes, { headers: { 'content-type': MARKDOWN_TYPE } });
