import { NamedError } from '@better-effect/core';
import { formatIssues } from '@better-effect/schema';
import type { Issue } from '@better-effect/schema';

function copiedIssue(issue: Issue): Issue {
  return { message: issue.message, path: [...issue.path] };
}

/**
 * The failure of `config`: it lists every problem in `issues` and keeps the value that a source threw as `cause`.
 * @see https://better-effect.dev/api/config/ConfigError
 */
export class ConfigError extends NamedError('ConfigError')<{
  readonly issues: readonly Issue[];
  readonly cause?: unknown;
  readonly message?: string;
}> {
  constructor(fields: {
    readonly issues: readonly Issue[];
    readonly cause?: unknown;
    readonly message?: string;
  }) {
    const issues = fields.issues.map(copiedIssue);
    super({ issues });
    Object.defineProperty(this, 'message', {
      value: fields.message ?? formatIssues(issues),
      enumerable: false,
      writable: true,
      configurable: true,
    });
    if (Object.hasOwn(fields, 'cause')) {
      Object.defineProperty(this, 'cause', {
        value: fields.cause,
        enumerable: false,
        writable: true,
        configurable: true,
      });
    }
  }
}
