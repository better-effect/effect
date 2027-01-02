import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { checkRepository, publicEntries, readPublicApi } from '../../lint-api.ts';
import type { ReusableSources } from '../../lint-api.ts';
import type { ApiCheckError } from '../../lint-api-model.ts';
import type { ApiCheckReport, ApiEntry, ApiRule, PublicApi } from '../../lint-api-types.ts';

function valueOf<A>(result: Result<A, ApiCheckError>): A {
  return result.kind === 'ok'
    ? result.value
    : unreachable(`expected the API check to succeed, got ${result.kind}`);
}

export function entriesOk(root: string): readonly ApiEntry[] {
  return valueOf(publicEntries(root));
}

export function apiOk(root: string, reusable?: ReusableSources): PublicApi {
  return valueOf(readPublicApi(root, entriesOk(root), reusable));
}

export function reportOk(
  root: string,
  rules?: readonly ApiRule[],
  reusable?: ReusableSources,
): ApiCheckReport {
  return valueOf(checkRepository(root, rules, reusable));
}
