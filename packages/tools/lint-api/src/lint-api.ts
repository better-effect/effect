import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { byPosition } from './lint-api-order.ts';
import { compareText, thenBy } from './lint-api-signals-sites.ts';
import { checkedEntries } from './lint-api-entries.ts';
import { readPublicApi } from './lint-api-signatures.ts';
import type { ReusableSources } from './lint-api-signatures.ts';
import { isExempt, mirroredDeclarations } from './lint-api/mirrors-tag.ts';
import { API_RULES, NO_NODE_BUILTINS_IN_ROOT_RULE, RULE_PREFIX } from './lint-api-model.ts';
import type { ApiCheckError } from './lint-api-model.ts';
import type { ApiCheckReport, ApiFinding, ApiRepository, ApiRule } from './lint-api-types.ts';

export function createReusableSources(): ReusableSources {
  return new Map();
}

export function checkRepository(
  repository: ApiRepository,
  rules: readonly ApiRule[] = API_RULES,
  reusable?: ReusableSources,
): Result<ApiCheckReport, ApiCheckError> {
  const entries = checkedEntries(repository);
  if (entries.kind !== 'ok') return entries;
  const read = readPublicApi(repository, entries.value, reusable);
  if (read.kind !== 'ok') return read;
  const api = read.value;
  const mirrored = mirroredDeclarations(api);
  const findings = rules
    .flatMap((rule) => rule.check(api))
    .filter(
      (finding) => finding.rule === NO_NODE_BUILTINS_IN_ROOT_RULE || !isExempt(finding, mirrored),
    )
    .toSorted((left, right) =>
      thenBy(byPosition(left, right), () => compareText(left.rule, right.rule)),
    );
  return ok({ entries: api.entries, signatures: api.signatures, findings });
}

export function formatFinding(finding: ApiFinding): string {
  const { file, line, rule, name, message } = finding;
  return `${file}:${String(line)}: ${RULE_PREFIX}${rule} ${name}: ${message}`;
}
