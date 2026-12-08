import { notImplemented } from '@better-effect/kernel';
import type { YagniRule } from '../kit/create-rule.ts';

export const noWireDepsRule: YagniRule = Object.freeze<YagniRule>({
  create: () => notImplemented(),
});
