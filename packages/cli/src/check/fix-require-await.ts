import type { FixGenerator } from './fix.ts';

export const requireAwaitFixes: FixGenerator = {
  id: 'require-await',
  generate: (context) => {
    throw notImplemented(context);
  },
};
