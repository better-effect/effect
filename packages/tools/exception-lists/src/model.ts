export type ListKind = 'allow-file' | 'constant' | 'rule-off';

export interface DetectedList {
  readonly file: string;
  readonly name: string;
  readonly kind: ListKind;
  readonly rule?: string;
}

export interface KnownList {
  readonly file: string;
  readonly name: string;
  readonly removedBy: string;
  readonly rule?: string;
}

export const ALLOW_FILE_SUFFIX = '-allow.json';
export const CONSTANT_NAME = Object.freeze(/_(?:DEBT|EXEMPT|PENDING)$/u);
export const ROOT_OFF_FILES = 'rootOff';
export const ROOT_OFF_REPO = 'rootOffForRepo';
export const WHOLE_LANGUAGE = 'TS';
export const INLINE_LIST = '[inline list]';
export const INLINE_SETTING = '[inline setting]';
export const SETTING_FACTORY = 'packages/lint/src/catalogue/internal-settings.ts';
export const SCRIPTS_FOLDER = 'tools/scripts';
export const KNOWN_SCRIPTS_FILE = 'packages/tools/exception-lists/known-scripts.json';
