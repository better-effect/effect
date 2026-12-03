// The API check rule for PC-102 (a): users pass a signal as `options.signal`.
import type { ApiRule } from '../lint-api.ts';

export const signalInOptions: ApiRule = {
  id: '',
  check: () => {
    throw new Error('not implemented');
  },
};
