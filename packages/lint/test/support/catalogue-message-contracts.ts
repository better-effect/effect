import type { MessageTable } from './catalogue-constants.ts';
import { MESSAGE_CONTRACTS_A } from './catalogue-message-contracts-a.ts';
import { MESSAGE_CONTRACTS_B } from './catalogue-message-contracts-b.ts';
import { MESSAGE_CONTRACTS_C } from './catalogue-message-contracts-c.ts';

export const MESSAGE_CONTRACTS: MessageTable = {
  ...MESSAGE_CONTRACTS_A,
  ...MESSAGE_CONTRACTS_B,
  ...MESSAGE_CONTRACTS_C,
};
