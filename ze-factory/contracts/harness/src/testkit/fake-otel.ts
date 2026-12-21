import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessID } from '@better-effect/zf-model';
import {
  envHas,
  envSet,
  envUnset,
  hasTool,
  installedTarget,
  mergeFile,
  mergeIfPresent,
  NO_QUIRKS,
  priorHomeOf,
  readDoc,
} from '../otel/index.ts';
import type {
  Doc,
  HarnessTelemetry,
  OtelSetup,
  OtelTarget,
  Prior,
  PriorHome,
  SetupError,
  Vars,
} from '../otel/index.ts';

const FAKE_ENV: Vars = Object.freeze({ FAKE_OTEL_ENABLED: '1' });

export function fakeTarget(id: HarnessID, displayName: string, binary: string = id): OtelTarget {
  const folder = (setup: OtelSetup): string => path.join(setup.paths.home, `.${id}`);
  const file = (setup: OtelSetup): string => path.join(folder(setup), 'settings.json');
  const homeOf = (setup: OtelSetup): PriorHome => priorHomeOf(id, file(setup), undefined);
  const set =
    (setup: OtelSetup) =>
    (doc: Doc, prior: Prior): void => {
      envSet(doc, prior, FAKE_ENV, homeOf(setup));
    };
  const unset =
    (setup: OtelSetup) =>
    (doc: Doc, prior: Prior): void => {
      envUnset(doc, prior, FAKE_ENV, homeOf(setup));
    };
  return Object.freeze(
    installedTarget({
      id,
      displayName,
      detect: (setup): Op<boolean> => hasTool(setup, binary, folder(setup)),
      check: (setup): Op<void, SetupError> =>
        op<{ errors: SetupError }>('fake-otel-check')(async (ctx) => {
          const doc = await ctx.use(readDoc(setup, file(setup)));
          const line = `${displayName} (${file(setup)} env)`;
          if (envHas(doc, FAKE_ENV)) setup.report.pass(line);
          else setup.report.fail(line);
        }),
      enable: (setup) => mergeFile(setup, file(setup), set(setup), `${displayName} telemetry env`),
      disable: (setup) =>
        mergeIfPresent(setup, file(setup), unset(setup), `removed ${displayName} telemetry env`),
    }),
  );
}

export function fakeUsage(id: HarnessID, processNames: readonly string[] = [id]): HarnessTelemetry {
  return Object.freeze({
    harness: id,
    vendor: id,
    modelVendors: [],
    provider: undefined,
    services: [],
    processNames,
    sessionDirectory: () => undefined,
    quirks: NO_QUIRKS,
    tokens: 'reported',
    logs: undefined,
    traces: undefined,
    sources: () => [],
  });
}
