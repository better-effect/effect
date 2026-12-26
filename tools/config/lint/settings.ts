import { scopedSettings } from '@better-effect/tools-lint-config';
import type { ScopedSettings } from '@better-effect/tools-lint-config';
import { CHANGED_SOURCES, TEST, TOOLING_PACKAGES } from './scope-names.ts';

const SCOPED: ScopedSettings = scopedSettings({
  test: TEST,
  sources: CHANGED_SOURCES,
  tooling: TOOLING_PACKAGES,
});

export const { testOff } = SCOPED;
export const SOURCES_ONLY = SCOPED.sourcesOnly;
export const RUNTIME_SOURCES_ONLY = SCOPED.runtimeSourcesOnly;
export const WARN_REASON = 'warn for the repository; enforced on touched files';
