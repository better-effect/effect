import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { byPosition, compareText, thenBy } from './lint-api-order.ts';
import { checkedEntries } from './lint-api-entries.ts';
import { readPublicApi } from './lint-api-signatures.ts';
import type { ReusableSources } from './lint-api-signatures.ts';
import { isExempt, mirroredDeclarations } from './lint-api/mirrors-tag.ts';
import { API_RULES, RULE_PREFIX } from './lint-api-model.ts';
import type { ApiCheckError, ApiCheckReport, ApiFinding, ApiRule } from './lint-api-model.ts';

export {
  AMBIENT_TYPE_ROOT,
  AMBIENT_TYPES,
  API_RULES,
  ApiCheckError,
  METADATA_EXPORT,
  RULE_PREFIX,
  SOURCE_CONDITION,
} from './lint-api-model.ts';
export type {
  ApiCheckReport,
  ApiEntry,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicParameter,
  PublicSignature,
  SignatureKind,
} from './lint-api-model.ts';
export { INTERNAL_SUBPATH, publicEntries, checkedEntries } from './lint-api-entries.ts';
export { guardedParameterOf, readPublicApi, returnTypeTextOf } from './lint-api-signatures.ts';
export { returnsNonOkResultCauseOf } from './lint-api-cause.ts';
export type { ReusableSources } from './lint-api-signatures.ts';

export function createReusableSources(): ReusableSources {
  return new Map();
}

export function checkRepository(
  root: string,
  rules: readonly ApiRule[] = API_RULES,
  reusable?: ReusableSources,
): Result<ApiCheckReport, ApiCheckError> {
  const entries = checkedEntries(root);
  if (entries.kind !== 'ok') return entries;
  const read = readPublicApi(root, entries.value, reusable);
  if (read.kind !== 'ok') return read;
  const api = read.value;
  const mirrored = mirroredDeclarations(api);
  const findings = rules
    .flatMap((rule) => rule.check(api))
    .filter((finding) => !isExempt(finding, mirrored))
    .toSorted((left, right) =>
      thenBy(byPosition(left, right), () => compareText(left.rule, right.rule)),
    );
  return ok({ entries: api.entries, signatures: api.signatures, findings });
}

export function formatFinding(finding: ApiFinding): string {
  const { file, line, rule, name, message } = finding;
  return `${file}:${String(line)}: ${RULE_PREFIX}${rule} ${name}: ${message}`;
}
