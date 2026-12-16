import { scopeRef } from '@better-effect/lint/internal';
import type { ScopeRef } from '@better-effect/lint/internal';

export const SCOPE_NAMES = Object.freeze([
  'ts',
  'code',
  'src',
  'tool-package-src',
  'ai-sdlc-tool-files',
  'published-package-fixture',
  'console-call-fixture',
  'tooling-packages',
  'lib',
  'kernel',
  'throw-fixtures',
  'tools',
  'test',
  'spec-files',
  'strict-equal-specs',
  'unreachable-spec',
  'name-class-exempt',
  'config-files',
  'tool-scripts',
  'tool-script-tests',
  'strict-boolean-scope',
  'param-names-debt',
  'prefer-for-of-debt',
  'probe-files',
  'pinned-sync-files',
  'method-signature-debt',
  'rename-debt',
  'package-src',
  'kernel-folder',
  'tools-border',
  'named-error-modules',
  'airlock-modules',
  'unwrap-modules',
  'top-level-folders',
  'root-files',
  'sync-rule-reads',
] as const);

export type ScopeName = (typeof SCOPE_NAMES)[number];

export type Scope = readonly ScopeName[];

export type RepoScopes = Readonly<Record<ScopeName, readonly string[]>>;

export function ref(name: ScopeName): ScopeRef {
  return scopeRef(name);
}

export const TS: Scope = Object.freeze(['ts'] as const);
export const CODE: Scope = Object.freeze(['code'] as const);
export const SRC: Scope = Object.freeze(['src'] as const);
export const TOOL_PACKAGE_SRC: Scope = Object.freeze(['tool-package-src'] as const);
export const CHANGED_SOURCES: Scope = Object.freeze(['src', 'tool-package-src'] as const);
export const DEPENDENCY_SCOPE: Scope = Object.freeze(['src', 'published-package-fixture'] as const);
export const CONSOLE_SCOPE: Scope = Object.freeze(['src', 'console-call-fixture'] as const);
export const TOOLING_PACKAGES: Scope = Object.freeze(['tooling-packages'] as const);
export const LIB: Scope = Object.freeze(['lib'] as const);
export const KERNEL: Scope = Object.freeze(['kernel'] as const);
export const THROW_FIXTURES: Scope = Object.freeze(['throw-fixtures'] as const);
export const TOOLS: Scope = Object.freeze(['tools'] as const);
export const TEST: Scope = Object.freeze(['test'] as const);
export const SPEC_FILES: Scope = Object.freeze(['spec-files'] as const);
export const STRICT_EQUAL_SPECS: Scope = Object.freeze(['strict-equal-specs'] as const);
export const UNREACHABLE_SPEC: Scope = Object.freeze(['unreachable-spec'] as const);
export const NAME_CLASS_EXEMPT: Scope = Object.freeze(['name-class-exempt'] as const);
export const CONFIG_FILES: Scope = Object.freeze(['config-files'] as const);
export const TOOL_SCRIPTS: Scope = Object.freeze(['tool-scripts'] as const);
export const TOOL_SCRIPT_TESTS: Scope = Object.freeze(['tool-script-tests'] as const);
export const STRICT_BOOLEAN_SCOPE: Scope = Object.freeze(['strict-boolean-scope'] as const);
export const PACKAGE_SRC: Scope = Object.freeze(['package-src'] as const);
export const SYNC_RULE_READS: Scope = Object.freeze(['sync-rule-reads'] as const);
export const RENAME_DEBT: Scope = Object.freeze(['rename-debt'] as const);

export const SCOPE_ORDER: readonly Scope[] = Object.freeze([
  TS,
  CODE,
  SRC,
  CHANGED_SOURCES,
  DEPENDENCY_SCOPE,
  CONSOLE_SCOPE,
  TOOLING_PACKAGES,
  LIB,
  KERNEL,
  TOOLS,
  TEST,
  SPEC_FILES,
]);
