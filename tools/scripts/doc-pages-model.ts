export const DOCS_FOLDER = 'docs';
export const PAGE_SUFFIX = '.md';
export const EXAMPLES_HEADING = '## Examples';
export const EXAMPLES_PLACEHOLDER = 'No examples yet.';
export const MISSING_SUMMARY = 'No summary yet.';
export const SIGNATURE_FENCE = 'dts';
export const ALIAS_PREFIX = 'Also exported as: ';
export const TYPE_ONLY_ALIAS_SUFFIX = ' (type only)';
export const TYPE_ONLY_NOTICE = 'Exported as a type only: it cannot be used as a value.';
export const API_URL_PREFIX = '/api';
export const ESCAPE_MARK = '_';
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

export interface ExportName {
  readonly name: string;
  readonly typeOnly: boolean;
}

export interface PageSpec {
  readonly name: string;
  readonly typeOnly: boolean;
  readonly others: readonly ExportName[];
  readonly summary: string;
  readonly signature: readonly string[];
}

export interface PageProblem {
  readonly message: string;
  readonly failing: boolean;
}
