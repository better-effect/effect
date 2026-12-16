export interface NoCommentsOptions {
  readonly publicExports: Readonly<Record<string, readonly string[]>>;
}

export const DEFAULT_NO_COMMENTS_OPTIONS: NoCommentsOptions = Object.freeze({
  publicExports: Object.freeze({}),
});
