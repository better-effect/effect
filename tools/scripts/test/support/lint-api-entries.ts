import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { checkRepository, publicEntries, readPublicApi } from '@better-effect/tools-lint-api';
import type {
  ReusableSources,
  ApiCheckError,
  ApiCheckReport,
  ApiEntry,
  ApiRule,
  PublicApi,
  ApiRepository,
} from '@better-effect/tools-lint-api';

export function repositoryOf(root: string): ApiRepository {
  return { root, packages: 'packages' };
}

function valueOf<A>(result: Result<A, ApiCheckError>): A {
  return result.kind === 'ok'
    ? result.value
    : unreachable(`expected the API check to succeed, got ${result.kind}`);
}

export function entriesOk(root: string): readonly ApiEntry[] {
  return valueOf(publicEntries(repositoryOf(root)));
}

export function apiOk(root: string, reusable?: ReusableSources): PublicApi {
  return valueOf(readPublicApi(repositoryOf(root), entriesOk(root), reusable));
}

export function reportOk(
  root: string,
  rules?: readonly ApiRule[],
  reusable?: ReusableSources,
): ApiCheckReport {
  return valueOf(checkRepository(repositoryOf(root), rules, reusable));
}
