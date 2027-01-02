import { panic } from '@better-effect/kernel';
import { rules } from '../../src/rules/index.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

export const RULE_ID = 'bound-hard-deadlines';
const registeredRule: YagniRule | undefined = rules[RULE_ID];
if (registeredRule === undefined) {
  panic(new Error(`${RULE_ID} is not registered under its new name`));
}
export const registered: YagniRule = registeredRule;
