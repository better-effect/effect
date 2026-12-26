import { DEFAULT_CLAIMS } from '@better-effect/zf-model';
import type { ClaimRefsBy, ClaimsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'claims';
const FIELD = 'refsBy';
const CREATE = 'createBy';
const FIELDS: readonly string[] = Object.freeze([FIELD, CREATE]);

function isRefsBy(value: unknown): value is ClaimRefsBy {
  return value === 'api' || value === 'git';
}

export function claimsIn(root: unknown, problems: string[]): { readonly claims?: ClaimsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  if (Object.keys(section).some((key) => !FIELDS.includes(key))) problems.push(KEY);
  const pathOf = (field: string): ClaimRefsBy | undefined => {
    if (!Object.hasOwn(section, field)) return undefined;
    const value = section[field];
    if (isRefsBy(value)) return value;
    problems.push(`${KEY}.${field}`);
    return undefined;
  };
  const refsBy = pathOf(FIELD) ?? DEFAULT_CLAIMS.refsBy;
  const createBy = pathOf(CREATE);
  if (createBy === 'git' && refsBy === 'api') problems.push(`${KEY}.${CREATE}`);
  return { claims: { refsBy, ...(createBy === undefined ? {} : { createBy }) } };
}
