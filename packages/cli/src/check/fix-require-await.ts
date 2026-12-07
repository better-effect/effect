import type { FixGenerator } from './fix.ts';

declare function notImplemented(...unused: readonly unknown[]): never;

export const requireAwaitFixes: FixGenerator = {
  id: 'require-await',
  generate: async (context) => notImplemented(context),
};
