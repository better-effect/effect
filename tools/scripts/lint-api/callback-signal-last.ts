// The API check rule for PC-102 (b): a callback we call gets the signal last.
import type { ApiRule } from '../lint-api.ts';

export const callbackSignalLast: ApiRule = {
  id: '',
  check: () => {
    throw new Error('not implemented');
  },
};
