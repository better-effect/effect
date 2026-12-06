import type { ApiRule } from '../lint-api.ts';

export const NO_BARE_UNKNOWN_RULE = 'no-bare-unknown';

export const UNKNOWN_ROLE_NAMES: readonly string[] = [
  'thrown',
  'reason',
  'defect',
  'failure',
  'value',
];

export const BARE_UNKNOWN_TYPES: readonly string[] = ['unknown', 'unknown | undefined'];

export const bareUnknownParameterMessage = (parameter: string): string => {
  throw notImplemented(parameter);
};

export const bareUnknownReturnMessage =
  'returns unknown: return the type the caller can use, or never';

export const noBareUnknown: ApiRule = {
  id: NO_BARE_UNKNOWN_RULE,
  check: (api) => {
    throw notImplemented(api);
  },
};
