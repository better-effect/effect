// The API check rule for PC-102 (b): a callback we call gets the signal last.
import { publicSignatureSites } from '../lint-api-signals.ts';
import type { SignatureSite } from '../lint-api-signals.ts';
import type { ApiFinding, ApiRule } from '../lint-api.ts';

export const CALLBACK_SIGNAL_LAST_RULE = 'callback-signal-last';

export const callbackSignalLastMessage = (parameter: string): string =>
  `passes the AbortSignal "${parameter}" before other parameters: make it the last parameter, or put it in the one context object (PC-102)`;

/** One finding for a callback, naming its first signal that is not last. */
function findingsOf(site: SignatureSite): readonly ApiFinding[] {
  const early = site.signals.find((signal) => !signal.last);
  if (site.shape !== 'callback' || early === undefined) return [];
  const { packageName, subpath, exportName, file, line, name } = site;
  const finding = {
    rule: CALLBACK_SIGNAL_LAST_RULE,
    packageName,
    subpath,
    exportName,
    file,
    line,
    name,
    message: callbackSignalLastMessage(early.name),
  };
  return [finding];
}

export const callbackSignalLast: ApiRule = {
  id: CALLBACK_SIGNAL_LAST_RULE,
  check: (api) => publicSignatureSites(api).flatMap(findingsOf),
};
