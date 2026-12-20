import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import {
  envHas,
  envSet,
  envUnset,
  hasTool,
  installedTarget,
  mergeFile,
  mergeIfPresent,
  NO_QUIRKS,
  readDoc,
} from '../otel/index.ts';
import type {
  Doc,
  HarnessTelemetry,
  OtelSetup,
  OtelTarget,
  Prior,
  SetupError,
  Vars,
} from '../otel/index.ts';

const FAKE_ENV: Vars = Object.freeze({ FAKE_OTEL_ENABLED: '1' });

export function fakeTarget(id: HarnessID, displayName: string): OtelTarget {
  const folder = (setup: OtelSetup): string => path.join(setup.paths.home, `.${id}`);
  const file = (setup: OtelSetup): string => path.join(folder(setup), 'settings.json');
  const set = (doc: Doc, prior: Prior): void => {
    envSet(doc, prior, FAKE_ENV);
  };
  const unset = (doc: Doc, prior: Prior): void => {
    envUnset(doc, prior, FAKE_ENV);
  };
  return Object.freeze(
    installedTarget({
      id,
      displayName,
      detect: (setup): Op<boolean> => hasTool(setup, id, folder(setup)),
      check: (setup): Op<void, SetupError> =>
        op<{ errors: SetupError }>('fake-otel-check')(async (ctx) => {
          const doc = await ctx.use(readDoc(setup, file(setup)));
          const line = `${displayName} (${file(setup)} env)`;
          if (envHas(doc, FAKE_ENV)) setup.report.pass(line);
          else setup.report.fail(line);
        }),
      enable: (setup) => mergeFile(setup, file(setup), set, `${displayName} telemetry env`),
      disable: (setup) =>
        mergeIfPresent(setup, file(setup), unset, `removed ${displayName} telemetry env`),
    }),
  );
}

export function fakeUsage(id: HarnessID): HarnessTelemetry {
  return Object.freeze({
    harness: id,
    vendor: id,
    quirks: NO_QUIRKS,
    logs: undefined,
    traces: undefined,
    sources: () => [],
  });
}
