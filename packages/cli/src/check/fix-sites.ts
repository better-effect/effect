import type { CheckFinding } from '../types.ts';
import type { FixSite } from './fix.ts';

declare function notImplemented(...unused: readonly unknown[]): never;

export const REQUIRE_AWAIT_RULE = '@typescript-eslint/require-await';

export const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

export const TEST_FILE_PATTERNS: readonly string[] = Object.freeze([
  '**/{test,tests,__tests__}/**/*.{ts,tsx,mts,cts}',
  '**/*.{spec,test}.{ts,tsx,mts,cts}',
]);

export const MECHANICAL_LABEL = 'mechanical (allow-list)';

export const LEFT_LABEL = 'left for the agent';

export const LEFT_NOT_A_SINGLE_RETURN =
  'the body does more than return one value: keep `async` and put the work behind an `await`';

export const LEFT_NOT_ALLOW_LISTED =
  'the returned value is not on the allow-list: use `async () => Promise.resolve(<value>)` only when evaluating the value cannot throw';

export const LEFT_NOT_AN_ARROW =
  'only arrow functions are rewritten: change the function or method the same way by hand';

export const LEFT_CLASSIFY_OPTIONS =
  'the call passes options besides `classify`: keep the inline `airlock`, or pick the helper by hand';

export const LEFT_CLASSIFY_SHAPE =
  'the argument is not an object literal with one `classify` property';

export const LEFT_HELPER_UNREACHABLE =
  '`classifyingAirlock` is not reachable from this package: add `{ "path": "../kernel/tsconfig.spec.json" }` to `references` of `tsconfig.spec.json`';

export function siteLine(site: FixSite): string {
  return notImplemented(site);
}

export function siteFinding(site: FixSite): CheckFinding {
  return notImplemented(site);
}

export function isTestFile(path: string): boolean {
  return notImplemented(path);
}
