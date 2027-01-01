import type { CreateOnceRule } from '@oxlint/plugins';
import { notImplemented } from '@better-effect/kernel';

export const noRawGitEnv: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a git environment that keeps the GIT variables of the caller in a test file',
    },
    schema: [],
    messages: {
      rawGitEnv:
        'A raw environment spread keeps `GIT_*` variables that can point Git at the caller’s repository. Replace the spread with `...isolatedGitEnvironment(home)` using a test-owned home. The runner equivalent is `GIT_ENVIRONMENT` from `./support/git-fixture.ts`.',
      runnerGitEnv:
        'A raw environment spread keeps `GIT_*` variables that can point Git at the caller’s repository. Replace the spread with `...GIT_ENVIRONMENT` from `./support/git-fixture.ts`. The shared test helper is `isolatedGitEnvironment(home)`.',
    },
  },
  createOnce() {
    return notImplemented();
  },
};
