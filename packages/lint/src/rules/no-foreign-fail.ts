import type { YagniRule } from '../kit/create-rule.ts';

export const noForeignFailRule: YagniRule = Object.freeze<YagniRule>({
  create: (context) => {
    // eslint-disable-next-line @better-effect/kernel-boundary -- RED stub that GREEN replaces (#2114)
    throw notImplemented(context);
  },
});
