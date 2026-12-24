import { changedHints, repoLint } from '@better-effect/tools-lint-config';
import type { RepoLint } from '@better-effect/tools-lint-config';
import { LINT_CONFIG } from '../../../../../tools/config/lint/index.ts';
import type { ScopeName } from '../../../../../tools/config/lint/scope-names.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

export { changedHints };

export const REPO_LINT: RepoLint<ScopeName> = repoLint(REPOSITORY_ROOT, LINT_CONFIG);

export const {
  gateBlocks,
  rootBlocks,
  repoConfigs,
  renderOxlintrc,
  scopes: SCOPES,
  settingsOf,
  unknownSettingIDs,
} = REPO_LINT;
