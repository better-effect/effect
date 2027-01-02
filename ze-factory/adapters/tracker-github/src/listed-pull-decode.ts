import { isRecord } from '@better-effect/kernel/guards';
import { isTrustedAuthor } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { numberField, textField, textOrEmpty } from './row-fields.ts';

export interface ListedPull {
  readonly baseBranch?: string;
  readonly number: number;
  readonly state: 'open' | 'closed' | 'merged';
  readonly closedAt: string;
  readonly mergedAt?: string;
  readonly headRepository: string;
  readonly trusted: boolean;
}

function listedState(text: string | undefined): ListedPull['state'] | undefined {
  if (text === 'OPEN') return 'open';
  if (text === 'CLOSED') return 'closed';
  return text === 'MERGED' ? 'merged' : undefined;
}

export function toListedPull(row: unknown, trust: AuthorTrust): ListedPull | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const state = listedState(textField(row, 'state'));
  if (number === undefined || state === undefined) return undefined;
  const baseBranch = textField(row, 'baseBranch');
  const merged = textField(row, 'mergedAt');
  return {
    number,
    state,
    ...(baseBranch === undefined ? {} : { baseBranch }),
    closedAt: textOrEmpty(row, 'closedAt'),
    headRepository: textOrEmpty(row, 'headRepository'),
    trusted: isTrustedAuthor(
      { login: textOrEmpty(row, 'author'), association: textOrEmpty(row, 'association') },
      trust,
    ),
    ...(merged === undefined ? {} : { mergedAt: merged }),
  };
}
