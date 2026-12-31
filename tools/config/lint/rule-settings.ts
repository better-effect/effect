import path from 'node:path';
import { NAMING_OPTIONS } from '@better-effect/lint/internal';
import type { InternalSetting } from '@better-effect/lint/internal';
import { publicExportsOf } from '../../scripts/changed-lint-public.ts';
import { CHANGED_SOURCES, KERNEL, PACKAGE_SRC, SRC, TS, ref } from './scope-names.ts';
import {
  CHANGED_ON,
  ROOT_ERROR,
  ROOT_WARN,
  bothGates,
  changedError,
  on,
  rootOff,
} from '@better-effect/tools-lint-config';
import { RUNTIME_SOURCES_ONLY, SOURCES_ONLY, WARN_REASON } from './settings.ts';

const BORDER = ref('kernel-folder');

const EXTERNAL_KEY_SELECTORS: readonly string[] = Object.freeze([
  'objectLiteralProperty',
  'typeProperty',
]);

function withoutExternalKeys(option: unknown): readonly unknown[] {
  const selector: unknown = Reflect.get(Object(option), 'selector');
  if (!Array.isArray(selector)) return [option];
  const kept = selector.filter((name) => !EXTERNAL_KEY_SELECTORS.includes(String(name)));
  return kept.length === 0 ? [] : [{ ...Object(option), selector: kept }];
}

const KEYS_WITHOUT_ACRONYM_CHECK = Object.freeze({
  selector: [...EXTERNAL_KEY_SELECTORS],
  format: null,
});

export const REPO_NAMING_OPTIONS: readonly unknown[] = Object.freeze([
  KEYS_WITHOUT_ACRONYM_CHECK,
  ...NAMING_OPTIONS.flatMap(withoutExternalKeys),
]);
const TOOLS_BORDER = ref('tools-border');
const GENERIC_ERROR_OPTIONS = Object.freeze([Object.freeze({ kernelDirs: BORDER })]);
const TYPE_IMPORT_OPTIONS = Object.freeze({
  prefer: 'type-imports',
  fixStyle: 'separate-type-imports',
});
const ROOT_WARN_ALL: InternalSetting = Object.freeze({ ...ROOT_WARN, reason: WARN_REASON });
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
export const PUBLIC_EXPORTS_OPTIONS: readonly unknown[] = Object.freeze([
  Object.freeze({ publicExports: publicExportsOf(REPO_ROOT) }),
]);

const BAN_EVERYWHERE: readonly InternalSetting[] = Object.freeze([on(TS), CHANGED_ON]);
const REPO_PATHS_OPTIONS = Object.freeze([
  Object.freeze({ folders: ref('top-level-folders'), files: ref('root-files') }),
]);
const ZOD_MINI_OPTIONS = Object.freeze({ validator: 'zod/mini' });
const LINE_LIMIT_OPTIONS = Object.freeze([
  Object.freeze({ max: 600, skipBlankLines: true, skipComments: true }),
]);

export const RULE_SETTINGS: Readonly<Record<string, readonly InternalSetting[]>> = Object.freeze({
  'explicit-return-type': [on(SRC)],
  'no-duplicate-error-name': [
    on(SRC, [{ platformNames: 'all', namedErrorModules: ref('named-error-modules') }]),
  ],
  'no-tag-on-data': [ROOT_WARN, CHANGED_ON],
  'no-unbounded-capacity': [ROOT_WARN, CHANGED_ON],
  'no-unlisted-secret': [ROOT_WARN, CHANGED_ON],
  'no-dynamic-span-name': [ROOT_WARN, CHANGED_ON],
  'no-untyped-failure': [ROOT_ERROR],
  'no-manual-cause': [ROOT_ERROR, CHANGED_ON],
  'no-leaky-failure-body': [ROOT_WARN, CHANGED_ON],
  'no-generic-error': [
    { gate: 'root', level: 'error', options: GENERIC_ERROR_OPTIONS },
    { gate: 'changed', level: 'error', options: GENERIC_ERROR_OPTIONS },
  ],
  'no-comments': [
    { ...ROOT_WARN_ALL, options: PUBLIC_EXPORTS_OPTIONS },
    on(SRC, PUBLIC_EXPORTS_OPTIONS),
    CHANGED_ON,
  ],
  'see-link-resolves': [ROOT_ERROR],
  'suggest-extract': [ROOT_WARN_ALL, CHANGED_ON],
  'no-effect-import': [ROOT_ERROR],
  'core-mcwa-only': bothGates(RUNTIME_SOURCES_ONLY),
  'no-top-level-await': bothGates(SOURCES_ONLY),
  'no-runtime-sniffing': bothGates(RUNTIME_SOURCES_ONLY),
  'no-magic-option-values': [ROOT_WARN, CHANGED_ON],
  'no-ok-flag-union': [ROOT_WARN, CHANGED_ON],
  'kernel-boundary': [
    ROOT_WARN_ALL,
    rootOff(KERNEL, 'the kernel is the one folder that may use raw primitives (DL-191)'),
    CHANGED_ON,
    { gate: 'changed', level: 'off', files: KERNEL },
  ],
  'no-raw-throw': [on(TS)],
  'no-settled-as-catch': [ROOT_WARN_ALL, CHANGED_ON],
  'no-unwrap-as-throw': [on(TS)],
  'no-weakmap-side-table': bothGates(SOURCES_ONLY),
  'airlock-at-edges': bothGates([
    changedError({
      allowDirs: BORDER,
      airlockDirs: TOOLS_BORDER,
      airlockModules: ref('airlock-modules'),
    }),
  ]),
  'airlock-needs-library-call': [
    { ...ROOT_WARN_ALL, options: [{ airlockDirs: TOOLS_BORDER }] },
    changedError({ airlockDirs: TOOLS_BORDER }),
  ],
  'fallible-returns-result': bothGates([
    changedError({ airlockDirs: TOOLS_BORDER, airlockModules: ref('airlock-modules') }),
  ]),
  'no-generic-airlock': [
    {
      ...ROOT_WARN_ALL,
      options: [{ airlockDirs: TOOLS_BORDER, airlockModules: ref('airlock-modules') }],
    },
    changedError({ airlockDirs: TOOLS_BORDER, airlockModules: ref('airlock-modules') }),
  ],
  'no-wire-deps': [ROOT_ERROR],
  'prefer-zod-mini': [
    { ...ROOT_WARN_ALL, options: [ZOD_MINI_OPTIONS] },
    changedError(ZOD_MINI_OPTIONS),
  ],
  'race-semantics': [ROOT_WARN, CHANGED_ON],
  'no-race-with-sleep': [ROOT_WARN, CHANGED_ON],
  'unwrap-at-edges': [
    changedError({
      allowDirs: BORDER,
      airlockDirs: TOOLS_BORDER,
      anywhere: true,
      unwrapModules: ref('unwrap-modules'),
    }),
    { gate: 'root', level: 'error', options: [{ unwrapModules: ref('unwrap-modules') }] },
  ],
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
  'max-lines-per-function': [
    { gate: 'root', level: 'warn', files: TS, options: LINE_LIMIT_OPTIONS, reason: WARN_REASON },
    { gate: 'changed', level: 'error', files: TS, options: LINE_LIMIT_OPTIONS },
  ],
  'consistent-type-assertions': [on(TS, [{ assertionStyle: 'never' }])],
  'naming-convention': [
    { gate: 'root', level: 'warn', files: TS, options: REPO_NAMING_OPTIONS, reason: WARN_REASON },
    { gate: 'changed', level: 'error', files: TS, options: REPO_NAMING_OPTIONS },
  ],
});

export const RULE_OVERRIDES: Readonly<Record<string, readonly InternalSetting[]>> = Object.freeze({
  'no-conflicting-dep-names': [],
  'no-unchecked-path': [ROOT_ERROR, CHANGED_ON],
  'no-io-outside-op': [
    { gate: 'changed', level: 'off' },
    { gate: 'changed', level: 'error', files: CHANGED_SOURCES },
    { gate: 'changed', level: 'off', files: KERNEL },
    on(CHANGED_SOURCES),
    rootOff(KERNEL, 'the kernel implements the ops that the rule asks for'),
  ],
  'no-repo-paths': [
    { gate: 'root', level: 'error', files: PACKAGE_SRC, options: REPO_PATHS_OPTIONS },
    { gate: 'changed', level: 'error', files: PACKAGE_SRC, options: REPO_PATHS_OPTIONS },
  ],
});
