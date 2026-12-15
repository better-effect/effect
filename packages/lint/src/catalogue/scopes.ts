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
  'published-src',
  'kernel-folder',
  'tools-border',
  'named-error-modules',
  'airlock-modules',
  'unwrap-modules',
  'top-level-folders',
] as const);

export type ScopeName = (typeof SCOPE_NAMES)[number];

export type Scope = readonly ScopeName[];

export type Scopes = Readonly<Record<ScopeName, readonly string[]>>;

export const SCOPE_KEY = '@better-effect/scope';

export interface ScopeRef {
  readonly [SCOPE_KEY]: ScopeName;
}

export function scopeRef(name: ScopeName): ScopeRef {
  return Object.freeze({ [SCOPE_KEY]: name });
}

function scopeOf(value: object): ScopeName | undefined {
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== SCOPE_KEY) return undefined;
  const name: unknown = Reflect.get(value, SCOPE_KEY);
  return SCOPE_NAMES.find((known) => known === name);
}

export function expandScope(scope: Scope, scopes: Scopes): readonly string[] {
  return Object.freeze(scope.flatMap((name) => scopes[name]));
}

export function expandOptions(value: unknown, scopes: Scopes): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    return Object.freeze(value.map((child: unknown) => expandOptions(child, scopes)));
  }
  const name = scopeOf(value);
  if (name !== undefined) return expandScope([name], scopes);
  return Object.freeze(
    Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, expandOptions(child, scopes)]),
    ),
  );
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
export const PUBLISHED_SRC: Scope = Object.freeze(['published-src'] as const);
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
