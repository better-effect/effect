// Shared helpers: the Standard Schema guard, abort racing and issue flattening. Not exported from the package.
import { ParseError, formatIssues } from "./parse-error.ts";
import type { Issue, StandardIssue, StandardPathSegment } from "./types.ts";

function isRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return (
    (typeof value === "object" && value !== null) || typeof value === "function"
  );
}

/** Throws a TypeError at once for something that is not a Standard Schema validator. */
export function assertStandard(schema: unknown, caller: string): void {
  const standard = isRecord(schema) ? schema["~standard"] : undefined;
  if (!isRecord(standard) || typeof standard["validate"] !== "function") {
    throw new TypeError(
      `${caller} needs a Standard Schema validator (a '~standard.validate' function)`,
    );
  }
}

/** Settles with `pending`, or rejects with the abort reason at once; a late answer is ignored. */
export function untilAborted<T>(
  signal: AbortSignal,
  pending: T | PromiseLike<T>,
): Promise<T> {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the abort reason is arbitrary
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(pending).then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (reason: unknown) => {
        signal.removeEventListener("abort", onAbort);
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a validator may reject with anything
        reject(reason);
      },
    );
  });
}

function plainKey(segment: StandardPathSegment): PropertyKey {
  return typeof segment === "object" ? segment.key : segment;
}

/** Copies message and flattened path only; nothing else of the validator's issue is kept. */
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
