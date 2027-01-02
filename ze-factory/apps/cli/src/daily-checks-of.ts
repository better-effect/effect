import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DailyReport } from '@better-effect/zf-director';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { priceAgeDays } from '@better-effect/zf-pricing';
import { checkProfile, telemetryFilesOf } from '@better-effect/zf-otel-setup';
import { telemetryRoster, telemetrySkips, telemetryStep } from './telemetry-check.ts';
import type { PriceSource } from './cli-types.ts';

export const DAILY_PROBES = 4;

export interface DailyChecksInput {
  readonly plugins: readonly HarnessPlugin[];
  readonly prices: PriceSource;
  readonly now: () => number;
  readonly exec: Exec;
  readonly config: DirectorConfig;
  readonly mainClone: string;
  readonly tracker: Pick<TrackerPort, 'login'>;
  readonly telemetryFolder?: string;
}

function versionOf(plugin: HarnessPlugin): Op<readonly [string, string] | undefined> {
  return op('daily-version')(async (task) => {
    const read = await task.use(settle(plugin.install.installed()));
    return read.kind === 'ok' && read.value !== undefined
      ? ([plugin.id, read.value] as const)
      : undefined;
  });
}

function versionsOf(input: DailyChecksInput): Op<Readonly<Record<string, string>>> {
  return op('daily-versions')(async (task) => {
    const rows = await task.use(all(input.plugins.map(versionOf), { concurrency: DAILY_PROBES }));
    return Object.fromEntries(rows.filter((row) => row !== undefined));
  });
}

function profilesKept(plugins: readonly HarnessPlugin[]): Op<boolean> {
  return op('daily-profiles')(async (task) => {
    for (const plugin of plugins) {
      const { profile, profileHome } = plugin.session;
      if (profile === undefined || profileHome === undefined) continue;
      const read = await task.use(
        settle(checkProfile({ folder: profileHome, profile, target: plugin.telemetry })),
      );
      if (read.kind !== 'ok' || read.value !== undefined) return false;
    }
    return true;
  });
}

function telemetryOf(input: DailyChecksInput): Op<DailyReport['telemetry']> {
  return op('daily-telemetry')(async (task) => {
    if (!(await task.use(profilesKept(input.plugins)))) return 'down';
    const names = input.plugins.map((plugin) => plugin.displayName);
    const read = await task.use(
      settle(
        telemetryStep(
          {
            config: input.config,
            mainClone: input.mainClone,
            dryRun: true,
            roster: telemetryRoster(input.plugins),
            known: names,
            skips: telemetrySkips(input.plugins),
          },
          input.exec,
        ),
      ),
    );
    if (read.kind !== 'ok') return 'unknown';
    return read.value.ok ? 'ok' : 'down';
  });
}

function loginOf(input: DailyChecksInput): Op<string | undefined> {
  return op('daily-login')(async (task) => {
    const read = await task.use(settle(input.tracker.login()));
    const login = read.kind === 'ok' ? read.value.trim() : '';
    return login === '' ? undefined : login;
  });
}

function filesPart(input: DailyChecksInput): Pick<DailyReport, 'telemetryFiles'> {
  const { telemetryFolder: folder } = input;
  if (folder === undefined) return {};
  const removeAfterDays = input.config.otel?.removeFilesAfterDays ?? 0;
  return { telemetryFiles: telemetryFilesOf({ folder, now: input.now(), removeAfterDays }) };
}

export function dailyChecksOf(input: DailyChecksInput): () => Op<DailyReport> {
  return () =>
    op('daily-report')(async (task) => {
      const prices = input.prices.read();
      return {
        priceAgeDays: prices.kind === 'ok' ? priceAgeDays(prices.value, input.now()) : undefined,
        harnessVersions: await task.use(versionsOf(input)),
        telemetry: await task.use(telemetryOf(input)),
        login: await task.use(loginOf(input)),
        ...filesPart(input),
      };
    });
}
