import { isBoolean } from '@better-effect/kernel/guards';

export function wipPushIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly wipPush?: boolean } {
  if (!Object.hasOwn(root, 'wipPush')) return {};
  const wipPush = root['wipPush'];
  if (isBoolean(wipPush)) return { wipPush };
  problems.push('wipPush');
  return {};
}
