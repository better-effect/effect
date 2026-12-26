export interface SharedConstant {
  readonly name: string;
  readonly value: number | string;
  readonly source: string;
  readonly home: string;
  readonly folders: readonly string[];
  readonly copyNames?: Readonly<RegExp>;
}

export const SHARED_CONSTANTS: readonly SharedConstant[] = Object.freeze([]);
