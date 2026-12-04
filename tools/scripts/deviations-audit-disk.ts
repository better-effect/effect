import type { DeviationsReader } from './deviations-audit.ts';

export const diskReader: (root: string) => DeviationsReader = () => {
  throw new Error('not implemented');
};
