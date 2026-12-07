import type { YagniRule } from '../kit/create-rule.ts';

export const noForeignFailRule: YagniRule = Object.freeze<YagniRule>({
  create: (context) => {
    notImplemented(context);
    return {};
  },
});
