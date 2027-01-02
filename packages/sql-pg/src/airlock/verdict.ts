import { settleSync } from '@better-effect/core';
import type { ConstraintKind } from './failures.ts';

export type Verdict =
  | { readonly tag: 'UniqueViolation'; readonly code?: string; readonly constraint?: string }
  | {
      readonly tag: 'ConstraintViolation';
      readonly kind: ConstraintKind;
      readonly code?: string;
      readonly constraint?: string;
    }
  | {
      readonly tag: 'Deadlock' | 'SerializationFailure' | 'DatabaseTimeout';
      readonly code?: string;
    }
  | { readonly tag: 'ConnectionFailed' | 'DatabaseError'; readonly code?: string };

export type Rule =
  | { readonly tag: 'ConstraintViolation'; readonly kind: ConstraintKind }
  | {
      readonly tag:
        | 'UniqueViolation'
        | 'Deadlock'
        | 'SerializationFailure'
        | 'DatabaseTimeout'
        | 'ConnectionFailed';
    };

export const UNIQUE: Rule = Object.freeze({ tag: 'UniqueViolation' });
export const DEADLOCK: Rule = Object.freeze({ tag: 'Deadlock' });
export const SERIALIZATION: Rule = Object.freeze({ tag: 'SerializationFailure' });
export const TIMEOUT: Rule = Object.freeze({ tag: 'DatabaseTimeout' });
export const CONNECTION: Rule = Object.freeze({ tag: 'ConnectionFailed' });
export const FOREIGN_KEY: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'foreign-key' });
export const NOT_NULL: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'not-null' });
export const CHECK: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'check' });
export const EXCLUSION: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'exclusion' });
export const TRIGGER: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'trigger' });
export const OTHER_CONSTRAINT: Rule = Object.freeze({ tag: 'ConstraintViolation', kind: 'other' });

export function ownValue(source: unknown, key: string): unknown {
  if (typeof source !== 'object' || source === null) return undefined;
  const read = settleSync((): unknown => Object.getOwnPropertyDescriptor(source, key)?.value);
  return read.kind === 'ok' ? read.value : undefined;
}

export function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function nameIn(value: unknown): string | undefined {
  return typeof value === 'string' ? textOf(value.trim()) : undefined;
}

export function verdictOf(rule: Rule, code: string | undefined, constraint?: string): Verdict {
  const coded = code === undefined ? {} : { code };
  const named = constraint === undefined ? {} : { constraint };
  if (rule.tag === 'ConstraintViolation') return { ...rule, ...coded, ...named };
  if (rule.tag === 'UniqueViolation') return { ...rule, ...coded, ...named };
  return { ...rule, ...coded };
}

export function otherVerdict(code: string): Verdict {
  return { tag: 'DatabaseError', code };
}
