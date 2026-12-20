import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { platformOf, removePath, SETUP_SYSTEM } from './airlocks/setup-system.ts';
import { SETUP_USAGE, step } from '@better-effect/zf-harness-contract/otel';
import type { OtelTarget } from '@better-effect/zf-harness-contract/otel';
import { SetupError } from './errors.ts';
import { claudeTarget } from './harnesses/claude/telemetry.ts';
import { codexTarget } from './harnesses/codex/telemetry.ts';
import { grokTarget } from './harnesses/grok/telemetry.ts';
import { opencodeTarget } from './harnesses/opencode/telemetry.ts';
import {
  checkCollector,
  installCollector,
  removeCollector,
  servicesSeen,
} from './setup-collector.ts';
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE, modeOf, pathsOf, Report } from './setup-context.ts';
import type { Env, Setup } from './setup-context.ts';
import { t3Target } from './setup-t3.ts';

export const TARGETS: readonly OtelTarget[] = Object.freeze([
  claudeTarget,
  codexTarget,
  grokTarget,
  opencodeTarget,
  t3Target,
]);

export const INSTALL_TARGETS: readonly OtelTarget[] = Object.freeze([
  claudeTarget,
  codexTarget,
  opencodeTarget,
  t3Target,
  grokTarget,
]);

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check')(async (ctx) => {
    setup.report.say('-- check');
    await ctx.use(checkCollector(setup));
    for (const target of TARGETS) await ctx.use(target.check(setup));
    const seen = await ctx.use(servicesSeen(setup.paths.base));
    setup.report.say(`services seen: ${seen === '' ? 'none yet' : seen}`);
  });
}

function install(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(installCollector(setup));
    for (const target of INSTALL_TARGETS) await ctx.use(target.enable(setup));
    await ctx.use(check(setup));
    if (!report.changed) {
      report.say('Nothing changed.');
      return;
    }
    report.say('');
    report.say(
      'Next: restart T3 Code once, so its server and new provider sessions read the settings.',
    );
    report.say(`Backups of each changed file: ${paths.backups}`);
  });
}

function uninstall(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-uninstall')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(removeCollector(setup));
    for (const target of TARGETS) await ctx.use(target.disable(setup));
    await ctx.use(step(removePath(paths.prior)));
    report.say('');
    report.say(
      'The settings were removed key by key, and each value from before the install came back.',
    );
    report.say('A value that a person changed after the install stays.');
    report.say(`The files as they were before the first install: ${paths.backups}/*.orig`);
    report.say(`The event files stay in ${paths.base}. Delete that folder to remove them.`);
    if (!report.changed) report.say('Nothing changed.');
  });
}

export function setupOtel(
  args: readonly string[],
  env: Env,
  now: number,
  print: (line: string) => void,
): Op<number, SetupError> {
  return op<{ errors: SetupError }>('setup-otel')(async (ctx) => {
    const mode = modeOf(args);
    if (mode === undefined)
      return ctx.fail(
        new SetupError({
          message: `unknown argument: ${args[0] ?? ''}`,
          code: EXIT_USAGE,
        }),
      );
    if (mode === 'help') {
      print(SETUP_USAGE);
      return EXIT_OK;
    }
    const platform = await ctx.use(step(platformOf()));
    const setup: Setup = {
      paths: pathsOf(env),
      platform,
      env,
      report: new Report(print),
      now,
      system: SETUP_SYSTEM,
    };
    if (mode === 'install') await ctx.use(install(setup));
    else if (mode === 'check') await ctx.use(check(setup));
    else await ctx.use(uninstall(setup));
    return setup.report.failed ? EXIT_FAILED : EXIT_OK;
  });
}
