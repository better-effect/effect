import { DEFAULT_CLAIMS } from '@better-effect/zf-model';
import type { ClaimRefsBy, ClaimsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'claims';
const FIELD = 'refsBy';

function isRefsBy(value: unknown): value is ClaimRefsBy {
  return value === 'api' || value === 'git';
}

export function claimsIn(root: unknown, problems: string[]): { readonly claims?: ClaimsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  if (Object.keys(section).some((key) => key !== FIELD)) problems.push(KEY);
  if (!Object.hasOwn(section, FIELD)) return { claims: DEFAULT_CLAIMS };
  const refsBy = section[FIELD];
  if (isRefsBy(refsBy)) return { claims: { refsBy } };
  problems.push(`${KEY}.${FIELD}`);
  return {};
}
