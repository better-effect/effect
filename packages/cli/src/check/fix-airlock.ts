import type { FixGenerator } from './fix.ts';

declare function notImplemented(...unused: readonly unknown[]): never;

export const airlockFixes: FixGenerator = {
  id: 'airlock',
  generate: async (context) => notImplemented(context),
};
