import { scopedSettings } from '@better-effect/tools-lint-config';
import type { ScopedSettings } from '@better-effect/tools-lint-config';
import { CHANGED_SOURCES, TEST, TOOLING_PACKAGES } from './scope-names.ts';

export const TEST_SHAPES_REASON =
  'test code builds floating ops, Effect-shaped data and plain failure classes on purpose';
export const UNREACHABLE_REASON = 'T-1525';
export const THROW_FIXTURES_REASON = 'rule fixtures throw on purpose (#2593)';

const SCOPED: ScopedSettings = scopedSettings({
  test: TEST,
  sources: CHANGED_SOURCES,
  tooling: TOOLING_PACKAGES,
});

export const { testOff } = SCOPED;
export const SOURCES_ONLY = SCOPED.sourcesOnly;
export const RUNTIME_SOURCES_ONLY = SCOPED.runtimeSourcesOnly;
