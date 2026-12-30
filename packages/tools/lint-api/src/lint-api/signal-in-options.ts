import { publicSignatureSites } from '../lint-api-signals.ts';
import type { SignalParameter, SignatureSite } from '../lint-api-signals-sites.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';

export const SIGNAL_IN_OPTIONS_RULE = 'signal-in-options';

export interface SignalSubject {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly index: number;
}

export const SIGNAL_SUBJECTS: readonly SignalSubject[] = Object.freeze([
  Object.freeze({
    packageName: '@better-effect/stream',
    subpath: '.',
    exportName: 'abortWhen',
    index: 0,
  }),
]);

export const signalInOptionsMessage = (parameter: string): string =>
  `takes an AbortSignal as the parameter "${parameter}": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)`;

function isSubject(site: SignatureSite, signal: SignalParameter): boolean {
  if (site.shape !== 'callable') return false;
  return SIGNAL_SUBJECTS.some(
    (subject) =>
      subject.packageName === site.packageName &&
      subject.subpath === site.subpath &&
      subject.exportName === site.exportName &&
      subject.exportName === site.name &&
      subject.index === signal.index,
  );
}

function isPassedByCaller(site: SignatureSite, signal: SignalParameter): boolean {
  return site.shape === 'callable' || signal.optional;
}

function findingsOf(site: SignatureSite): readonly ApiFinding[] {
  const { packageName, subpath, exportName, file, line, name } = site;
  return site.signals
    .filter((signal) => isPassedByCaller(site, signal) && !isSubject(site, signal))
    .map((signal) => {
      const finding = {
        rule: SIGNAL_IN_OPTIONS_RULE,
        packageName,
        subpath,
        exportName,
        file,
        line,
        name,
        message: signalInOptionsMessage(signal.name),
      };
      return finding;
    });
}

export const signalInOptions: ApiRule = Object.freeze({
  id: SIGNAL_IN_OPTIONS_RULE,
  check: (api: PublicApi) => publicSignatureSites(api).flatMap(findingsOf),
});
