import { fail } from 'node:assert/strict';
import { rowOf } from '@better-effect/lint';
import type { CatalogueRow } from '@better-effect/lint';
import { NAMING_OPTIONS } from '@better-effect/lint/internal';
import type { InternalSetting } from '@better-effect/lint/internal';
import {
  CHANGED_SOURCES,
  KERNEL,
  NAME_CLASS_EXEMPT,
  PACKAGE_SRC,
  RENAME_DEBT,
  SRC,
  SYNC_RULE_READS,
  THROW_FIXTURES,
  TS,
  ref,
} from './scope-names.ts';
import {
  CHANGED_ON,
  OLD_TAG_REASON,
  ROOT_ERROR,
  ROOT_WARN,
  RUNTIME_SOURCES_ONLY,
  SOURCES_ONLY,
  TEST_PROBES_REASON,
  TEST_SHAPES_REASON,
  THROW_FIXTURES_REASON,
  bothGates,
  changedError,
  defaultSettings,
  on,
  rootOff,
  rootOffForRepo,
  testOff,
} from './settings.ts';

const BORDER = ref('kernel-folder');
const TOOLS_BORDER = ref('tools-border');
const GENERIC_ERROR_OPTIONS = Object.freeze([Object.freeze({ kernelDirs: BORDER })]);
const TYPE_IMPORT_OPTIONS = Object.freeze({
  prefer: 'type-imports',
  fixStyle: 'separate-type-imports',
});
const BAN_EVERYWHERE: readonly InternalSetting[] = Object.freeze([on(TS), CHANGED_ON]);
const REPO_PATHS_OPTIONS = Object.freeze([
  Object.freeze({ folders: ref('top-level-folders'), files: ref('root-files') }),
]);

export const RULE_SETTINGS: Readonly<Record<string, readonly InternalSetting[]>> = Object.freeze({
  'explicit-return-type': [rootOff(TS, 'DL-379'), on(SRC)],
  'no-floating-op': [testOff(TEST_SHAPES_REASON)],
  'forward-signal': [testOff(TEST_SHAPES_REASON)],
  'no-nonexhaustive-switch': [testOff(TEST_PROBES_REASON)],
  'no-duplicate-error-name': [
    on(SRC, [{ platformNames: 'all', namedErrorModules: ref('named-error-modules') }]),
  ],
  'no-instanceof-failure': [testOff(TEST_PROBES_REASON)],
  'no-name-class-mismatch': [
    testOff(TEST_SHAPES_REASON),
    rootOff(NAME_CLASS_EXEMPT, TEST_SHAPES_REASON),
  ],
  'no-tag-on-data': [ROOT_WARN],
  'no-ignored-outcome': [testOff(TEST_PROBES_REASON)],
  'no-promise-all-in-op': [testOff(TEST_PROBES_REASON)],
  'no-unbounded-capacity': [ROOT_WARN],
  'no-unlisted-secret': [ROOT_WARN],
  'no-dynamic-span-name': [ROOT_WARN],
  'no-untyped-failure': [ROOT_ERROR],
  'no-leaky-failure-body': [ROOT_WARN],
  'no-orphan-promise': [testOff(TEST_PROBES_REASON)],
  'no-generic-error': [
    { gate: 'root', level: 'error', options: GENERIC_ERROR_OPTIONS },
    { gate: 'changed', level: 'error', options: GENERIC_ERROR_OPTIONS },
  ],
  'no-comments': [rootOffForRepo('111 findings in 20 files on main; turns on in #3127')],
  'see-link-resolves': [ROOT_ERROR],
  'no-shared-op-state': [testOff(TEST_PROBES_REASON)],
  'name-your-ops': [testOff(TEST_PROBES_REASON)],
  'suggest-extract': [rootOffForRepo('35 findings in 22 files on main; turns on in #3128')],
  'no-effect-import': [ROOT_ERROR],
  'no-effect-data-shape': [testOff(TEST_SHAPES_REASON)],
  'core-mcwa-only': bothGates(RUNTIME_SOURCES_ONLY),
  'no-top-level-await': bothGates(SOURCES_ONLY),
  'no-runtime-sniffing': bothGates(RUNTIME_SOURCES_ONLY),
  'no-magic-option-values': [ROOT_WARN],
  'kernel-boundary': [
    { gate: 'changed', level: 'off', files: KERNEL },
    rootOffForRepo('8 findings in 7 files on main; turns on in #3126'),
  ],
  'no-raw-throw': [
    on(TS),
    rootOff(THROW_FIXTURES, THROW_FIXTURES_REASON),
    { gate: 'changed', level: 'off', files: THROW_FIXTURES },
  ],
  'no-weakmap-side-table': bothGates(SOURCES_ONLY),
  'airlock-at-edges': bothGates([
    changedError({
      allowDirs: BORDER,
      airlockDirs: TOOLS_BORDER,
      airlockModules: ref('airlock-modules'),
    }),
  ]),
  'no-wire-deps': [ROOT_ERROR],
  'race-semantics': [ROOT_WARN],
  'unwrap-at-edges': [
    changedError({
      allowDirs: BORDER,
      airlockDirs: TOOLS_BORDER,
      anywhere: true,
      unwrapModules: ref('unwrap-modules'),
    }),
    { gate: 'root', level: 'error', options: [{ unwrapModules: ref('unwrap-modules') }] },
  ],
  'no-underscore-tag': [testOff(OLD_TAG_REASON)],
  'no-floating-promises': [
    on(TS, [{ ignoreVoid: false, ignoreIIFE: false }]),
    changedError({ ignoreVoid: false, ignoreIIFE: false }),
  ],
  'no-misused-promises': [CHANGED_ON],
  'no-namespace': [CHANGED_ON],
  'consistent-type-imports': [on(TS, [TYPE_IMPORT_OPTIONS]), changedError(TYPE_IMPORT_OPTIONS)],
  'no-empty': [on(TS, [{ allowEmptyCatch: false }]), changedError({ allowEmptyCatch: false })],
  'no-eval': BAN_EVERYWHERE,
  'no-new-func': BAN_EVERYWHERE,
  'no-unsafe-finally': BAN_EVERYWHERE,
  'no-async-promise-executor': BAN_EVERYWHERE,
  'no-promise-executor-return': BAN_EVERYWHERE,
  'preserve-caught-error': BAN_EVERYWHERE,
  'consistent-type-assertions': [on(TS, [{ assertionStyle: 'never' }])],
  'naming-convention': [
    on(TS, NAMING_OPTIONS),
    rootOff(RENAME_DEBT, 'temporary until #3138: the names of these files are renamed there'),
  ],
});

export const RULE_OVERRIDES: Readonly<Record<string, readonly InternalSetting[]>> = Object.freeze({
  'no-conflicting-dep-names': [],
  'no-io-outside-op': [
    { gate: 'changed', level: 'off' },
    { gate: 'changed', level: 'error', files: CHANGED_SOURCES },
    { gate: 'changed', level: 'off', files: KERNEL },
    { gate: 'changed', level: 'off', files: SYNC_RULE_READS },
    rootOffForRepo('37 findings in 9 files on main; turns on in #3130'),
  ],
  'no-repo-paths': [
    { gate: 'root', level: 'error', files: PACKAGE_SRC, options: REPO_PATHS_OPTIONS },
    { gate: 'changed', level: 'error', files: PACKAGE_SRC, options: REPO_PATHS_OPTIONS },
  ],
});

export function unknownSettingIDs(): readonly string[] {
  const named = [...Object.keys(RULE_SETTINGS), ...Object.keys(RULE_OVERRIDES)];
  return named.filter((id) => rowOf(id) === undefined);
}

export function checkedSettingIDs(): void {
  const [unknown] = unknownSettingIDs();
  if (unknown !== undefined)
    fail(`the repository settings name "${unknown}", which is no catalogue row`);
}

export function settingsOf(row: CatalogueRow): readonly InternalSetting[] {
  const own = RULE_OVERRIDES[row.id];
  if (own !== undefined) return own;
  return [...defaultSettings(row), ...(RULE_SETTINGS[row.id] ?? [])];
}
