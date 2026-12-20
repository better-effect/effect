import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  envHas,
  envSet,
  envUnset,
  hasTool,
  installedTarget,
  mergeFile,
  mergeIfPresent,
  readDoc,
} from '@better-effect/zf-harness-contract/otel';
import type {
  Doc,
  OtelSetup,
  OtelTarget,
  Prior,
  SetupError,
} from '@better-effect/zf-harness-contract/otel';
import { CLAUDE_ENV } from './setup-claude.ts';

const NAME = 'Claude Code';

function settingsFile(setup: OtelSetup): string {
  return path.join(setup.paths.home, '.claude', 'settings.json');
}

function setClaude(doc: Doc, prior: Prior): void {
  envSet(doc, prior, CLAUDE_ENV);
}

function unsetClaude(doc: Doc, prior: Prior): void {
  envUnset(doc, prior, CLAUDE_ENV);
}

function detect(setup: OtelSetup): Op<boolean> {
  return hasTool(setup, 'claude', path.join(setup.paths.home, '.claude'));
}

function check(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-claude')(async (ctx) => {
    const file = settingsFile(setup);
    const doc = await ctx.use(readDoc(setup, file));
    if (envHas(doc, CLAUDE_ENV)) setup.report.pass(`${NAME} (${file} env)`);
    else setup.report.fail(`${NAME} (${file} env)`);
  });
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return mergeFile(setup, settingsFile(setup), setClaude, `${NAME} telemetry env`);
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return mergeIfPresent(setup, settingsFile(setup), unsetClaude, `removed ${NAME} telemetry env`);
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
