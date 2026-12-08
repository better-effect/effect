export interface VersionConstant {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

export type VersionRunner = (root: string) => void;

export interface LiteralSite {
  readonly file: string;
  readonly name: string;
  readonly shape: 'single' | 'record';
}

export const LITERAL_SITES: readonly LiteralSite[] = Object.freeze([
  Object.freeze({ file: 'packages/cli/src/deps.ts', name: 'RELEASE_VERSIONS', shape: 'record' }),
  Object.freeze({ file: 'packages/cli/src/upgrade/run.ts', name: 'CLI_VERSION', shape: 'single' }),
  Object.freeze({ file: 'packages/lint/src/presets.ts', name: 'PLUGIN_VERSION', shape: 'single' }),
  Object.freeze({
    file: 'tools/scripts/new-package.ts',
    name: 'SCAFFOLD_VERSION',
    shape: 'single',
  }),
]);

export const GROUP_PREFIX = '@better-effect/';
export const PRERELEASE_MODE = 'pre';
export const PRERELEASE_TAG = 'alpha';
export const ALPHA_VERSION_PATTERN: Readonly<RegExp> = Object.freeze(/^0\.1\.0-alpha\.\d+$/);
export const BOOTSTRAP_SOURCE_VERSION = '0.1.0';
export const BOOTSTRAP_TARGET_VERSION = '0.1.0-alpha.0';
export const BOOTSTRAP_FLAG = '--bootstrap-alpha';
export const CHANGESET_BIN = 'node_modules/@changesets/cli/bin.js';
export const USAGE = `usage: pnpm release:version [${BOOTSTRAP_FLAG}]`;

export const CHANGESET_DIR = '.changeset';
export const CONSUMED_DIR = '.changeset/pre';
export const CONFIG_FILE = '.changeset/config.json';
export const PRE_FILE = '.changeset/pre.json';
export const PACKAGES_DIR = 'packages';
export const TOOLS_DIR = 'packages/tools';
export const MANIFEST = 'package.json';
export const CHANGELOG = 'CHANGELOG.md';
export const NOT_A_CHANGESET: Readonly<RegExp> = Object.freeze(
  /^(?:\..*|[Rr][Ee][Aa][Dd][Mm][Ee]\.md|(?:AGENTS|CLAUDE|GEMINI)\.md)$/u,
);
export const FENCE = '---';
export const ENTRY_LINE: Readonly<RegExp> = Object.freeze(
  /^(?:'[^']*'|"[^"\\]*"|\w[\w.~/-]*)[ \t]*:(?:[ \t]+(["']?)(major|minor|patch|none)\1)?[ \t]*$/u,
);
export const CONTINUATION_LINE: Readonly<RegExp> = Object.freeze(
  /^ [ \t]*(["']?)(major|minor|patch|none)\1[ \t]*$/u,
);
export const YAML_COMMENT: Readonly<RegExp> = Object.freeze(/(?:^|\s)#.*$/u);
export const MANIFEST_VERSION: Readonly<RegExp> = Object.freeze(
  /("version"[ \t]*:[ \t]*")[^"]*(")/u,
);
export const RECORD_ENTRY_SOURCE = "(:[ \\t]*')([^']*)(')";
export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
