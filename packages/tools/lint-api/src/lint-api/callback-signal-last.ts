import { publicSignatureSites } from '../lint-api-signals.ts';
import type { SignatureSite } from '../lint-api-signals-sites.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';

export const CALLBACK_SIGNAL_LAST_RULE = 'callback-signal-last';

export const callbackSignalLastMessage = (parameter: string): string =>
  `passes the AbortSignal "${parameter}" before other parameters: make it the last parameter, or put it in the one context object (PC-102)`;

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

export const callbackSignalLast: ApiRule = Object.freeze({
  id: CALLBACK_SIGNAL_LAST_RULE,
  check: (api: PublicApi) => publicSignatureSites(api).flatMap(findingsOf),
});
