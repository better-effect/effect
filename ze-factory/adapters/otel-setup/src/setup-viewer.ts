import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileIs, step } from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { fileState, removePath } from './airlocks/setup-system.ts';
import { checkDaemon, installDaemon } from './daemon.ts';
import type { Daemon } from './daemon.ts';
import type { Setup } from './setup-context.ts';
import { removeService, serviceFile } from './user-service.ts';
import type { UserService } from './user-service.ts';
import {
  JAEGER_RELEASES,
  JAEGER_SHA256,
  JAEGER_VERSION,
  VIEWER_LABEL,
  VIEWER_OTLP_PORT,
  VIEWER_QUERY_PORT,
  VIEWER_UI,
  VIEWER_UI_PORT,
  VIEWER_UNIT,
  viewerConfig,
} from './viewer-texts.ts';

const UI_POLLS = 10;
const UI_PAUSE_MS = 1000;
const VIEWER_PORTS: readonly number[] = Object.freeze([
  VIEWER_OTLP_PORT,
  VIEWER_QUERY_PORT,
  VIEWER_UI_PORT,
]);

function viewerService({ paths }: Setup): UserService {
  return {
    label: VIEWER_LABEL,
    unit: VIEWER_UNIT,
    plistFile: paths.viewerPlist,
    unitFile: paths.viewerUnit,
  };
}

function viewerDaemon(setup: Setup): Daemon {
  const { paths, platform } = setup;
  const folder = `jaeger-${JAEGER_VERSION}-${platform.os}-${platform.cpu}`;
  const asset = `${folder}.tar.gz`;
  return {
    name: 'viewer',
    about: 'better-effect local trace viewer (Jaeger, loopback only)',
    pin: {
      name: 'jaeger',
      version: JAEGER_VERSION,
      versionArgs: ['version'],
      bin: paths.viewerBin,
      asset,
      url: `${JAEGER_RELEASES}/v${JAEGER_VERSION}/${asset}`,
      sha256: JAEGER_SHA256[`${platform.os}_${platform.cpu}`],
      member: `${folder}/jaeger`,
    },
    conf: paths.viewerConf,
    config: viewerConfig(),
    log: paths.viewerLog,
    service: viewerService(setup),
    ports: VIEWER_PORTS,
  };
}

export function viewerInstalled(setup: Setup): Op<boolean> {
  return op('setup-otel-viewer-installed')(async ({ signal }) => {
    await yieldNow();
    return !signal.aborted && fileIs(fileState(serviceFile(setup, viewerService(setup))), 'file');
  });
}

export function installViewer(setup: Setup): Op<void, SetupError> {
  return installDaemon(setup, viewerDaemon(setup));
}

function uiAnswers(setup: Setup, polls: number): Op<boolean> {
  return op('setup-otel-viewer-ui')(async (ctx) => {
    for (let poll = 1; ; poll += 1) {
      const ran = setup.command('curl', ['-fsS', '-m', '5', '-o', '/dev/null', `${VIEWER_UI}/`]);
      if (ran.status === 0) return true;
      if (poll >= polls) return false;
      await ctx.sleep(UI_PAUSE_MS);
    }
  });
}

export function checkViewer(setup: Setup, asked: boolean): Op<void> {
  return op('setup-otel-check-viewer')(async (ctx) => {
    const { report } = setup;
    const wrong = (what: string): void => {
      if (asked) report.fail(what);
      else report.skip(`${what}: the viewer is optional, pnpm setup-otel --viewer repairs it`);
    };
    if (!(await ctx.use(viewerInstalled(setup)))) {
      if (asked) report.fail('viewer is not installed (pnpm setup-otel --viewer)');
      else report.skip('viewer is not installed (pnpm setup-otel --viewer)');
      return;
    }
    await ctx.use(checkDaemon(setup, viewerDaemon(setup), wrong));
    if (await ctx.use(uiAnswers(setup, asked ? UI_POLLS : 1)))
      report.pass(`viewer page ${VIEWER_UI}`);
    else wrong(`viewer page ${VIEWER_UI} does not answer`);
  });
}

export function removeViewer(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-viewer')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(removeService(setup, viewerService(setup)));
    if (!fileIs(fileState(paths.viewerConf), 'file')) return;
    await ctx.use(step(removePath(paths.viewerConf)));
    report.change('removed the viewer config');
  });
}
