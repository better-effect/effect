import { err, ok, panic } from '@better-effect/core';
import type { Err, Ok, SyncResult } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';

export const DOCS_FOLDER = 'docs';
export const PAGE_SUFFIX = '.md';
export const EXAMPLES_HEADING = '## Examples';
export const EXAMPLES_PLACEHOLDER = 'No examples yet.';
export const MISSING_SUMMARY = 'No summary yet.';
export const SIGNATURE_FENCE = 'dts';
export const TYPE_ONLY_NOTICE = 'Exported as a type only: it cannot be used as a value.';
export const API_URL_PREFIX = '/api';
export const DOCS_SITE_URL = 'https://better-effect.website';
export const PLACEHOLDER_NOTE = 'placeholder, no examples yet';
export const NAME_SEPARATOR_PATTERN = /_+/;
export const WORD_BOUNDARY_PATTERN = /(?<=[a-z0-9$])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;
export const WORD_JOINER = '-';
export const SECTION_HEADING_PATTERN = /^## `([^`]+)`$/;
export const PAGE_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const WINDOWS_DEVICE_NAMES: readonly string[] = [
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
];

export type PageKind = 'function' | 'type' | 'other';

export interface PageSpec {
  readonly name: string;
  readonly kind: PageKind;
  readonly typeOnly: boolean;
  readonly summary: string;
  readonly signature: readonly string[];
}

export interface Page {
  readonly fileName: string;
  readonly title: string;
  readonly specs: readonly PageSpec[];
}

export interface DocPage {
  readonly folder: string;
  readonly title: string;
  readonly placeholder: boolean;
}

export interface EntryRead {
  readonly specs: readonly PageSpec[];
  readonly problems: readonly string[];
}

export interface PageSet {
  readonly pages: readonly Page[];
  readonly problems: readonly string[];
}

export interface PageProblem {
  readonly message: string;
  readonly failing: boolean;
}

export type Read<T> = Ok<T> | Err<readonly PageProblem[]>;

export interface Moves {
  readonly carried: ReadonlyMap<string, string>;
  readonly taken: ReadonlySet<string>;
  readonly problems: readonly PageProblem[];
}

export function settle<T>(result: SyncResult<T, PageProblem>): Read<T> {
  switch (result.kind) {
    case 'ok':
      return ok(result.value);
    case 'failure':
      return err([result.error]);
    case 'defect':
      return panic(result.defect);
    default:
      return result satisfies never;
  }
}

const SYSTEM_CALL_FIELD = 'syscall';

export function failing(message: string): PageProblem {
  return { message, failing: true };
}

export function readFailure(
  folder: string,
  file: string,
): (thrown: unknown) => PageProblem | undefined {
  return (thrown) => {
    const code =
      thrown instanceof Error && SYSTEM_CALL_FIELD in thrown ? errorCode(thrown) : undefined;
    return code === undefined ? undefined : failing(`${folder}: cannot read ${file} (${code})`);
  };
}
