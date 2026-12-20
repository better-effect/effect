import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SetupError } from '../../errors.ts';
import type { OtelTarget } from '../../otel-target.ts';
import type { Setup } from '../../setup-context.ts';
import { hasTool, mergeFile, mergeIfPresent, readDoc } from '../../setup-files.ts';
import { envHas, envSet, envUnset } from '../../setup-merges.ts';
import type { Doc, Prior } from '../../setup-merges.ts';
import { installedTarget } from '../../setup-target.ts';
import { CLAUDE_ENV } from './setup-claude.ts';

const NAME = 'Claude Code';

function setClaude(doc: Doc, prior: Prior): void {
  envSet(doc, prior, CLAUDE_ENV);
}

function unsetClaude(doc: Doc, prior: Prior): void {
  envUnset(doc, prior, CLAUDE_ENV);
}

function detect(setup: Setup): Op<boolean> {
  return hasTool(setup.paths, 'claude', path.join(setup.paths.home, '.claude'));
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-claude')(async (ctx) => {
    const { paths, report } = setup;
    const doc = await ctx.use(readDoc(paths.claude));
    if (envHas(doc, CLAUDE_ENV)) report.pass(`${NAME} (${paths.claude} env)`);
    else report.fail(`${NAME} (${paths.claude} env)`);
  });
}

function enable(setup: Setup): Op<void, SetupError> {
  return mergeFile(setup, setup.paths.claude, setClaude, `${NAME} telemetry env`);
}

function disable(setup: Setup): Op<void, SetupError> {
  return mergeIfPresent(setup, setup.paths.claude, unsetClaude, `removed ${NAME} telemetry env`);
}

export const claudeTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'claude',
    displayName: NAME,
    detect,
    check,
    enable,
    disable,
  }),
);
