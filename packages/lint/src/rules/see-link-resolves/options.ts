export const DEFAULT_DOCS_ORIGIN = 'https://better-effect.dev';

export const DEFAULT_PAGE_PATHS: readonly string[] = Object.freeze([]);

export interface SeeLinkResolvesOptions {
  readonly publicExports: Readonly<Record<string, readonly string[]>>;
  readonly pagePaths: readonly string[];
  readonly docsOrigin: string;
}

export const DEFAULT_SEE_LINK_RESOLVES_OPTIONS: SeeLinkResolvesOptions = Object.freeze({
  publicExports: Object.freeze({}),
  pagePaths: DEFAULT_PAGE_PATHS,
  docsOrigin: DEFAULT_DOCS_ORIGIN,
});
