import { panic } from '@better-effect/core';
import { ParseError, formatIssues } from './parse-error.ts';
import type { Issue, StandardIssue, StandardPathSegment } from './types.ts';

// oxlint-disable-next-line local/no-guard-copy -- functions pass here, unlike the shared isRecord
function isRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

export function assertStandard(schema: unknown, caller: string): void {
  const standard = isRecord(schema) ? schema['~standard'] : undefined;
  if (!isRecord(standard) || typeof standard['validate'] !== 'function') {
    return panic(
      new TypeError(
        `${caller} needs a Standard Schema validator (a '~standard.validate' function)`,
      ),
    );
  }
}

function plainKey(segment: StandardPathSegment): PropertyKey {
  return typeof segment === 'object' ? segment.key : segment;
}

export function toIssues(issues: readonly StandardIssue[]): Issue[] {
  return issues.map((issue) => ({
    message: issue.message,
    path: (issue.path ?? []).map(plainKey),
  }));
}

export function parseError(issues: readonly StandardIssue[]): ParseError {
  const copied = toIssues(issues);
  return new ParseError({ issues: copied, message: formatIssues(copied) });
}
