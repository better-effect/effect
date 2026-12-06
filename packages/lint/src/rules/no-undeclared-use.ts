import type { YagniRule } from '../kit/create-rule.ts';

export const noUndeclaredUseRule: YagniRule = Object.freeze<YagniRule>({
  create: (context) => {
    throw notImplemented(context);
  },
});
