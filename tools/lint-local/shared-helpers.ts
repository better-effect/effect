export interface SharedHelperEntry {
  readonly home: string;
  readonly name: string;
  readonly importPath: string;
  readonly folders: readonly string[];
}

export const SHARED_HELPERS: readonly SharedHelperEntry[] = Object.freeze([]);
