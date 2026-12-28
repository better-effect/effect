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
  priorHomeOf,
  readDoc,
} from '@better-effect/zf-harness-contract/otel';
import type {
  Doc,
  OtelSetup,
  OtelTarget,
  Prior,
  PriorHome,
  SetupError,
} from '@better-effect/zf-harness-contract/otel';
import { CLAUDE_ENV } from './setup-claude.ts';
import { CLAUDE_BINARY } from '../binary.ts';
import { claudeConfigDir, claudeSettingsPath } from '../settings-path.ts';

const NAME = 'Claude Code';
const LEGACY_SECTION = 'claude';

function claudeHost(setup: OtelSetup): { env: OtelSetup['env']; userHome: string } {
  return { env: setup.env, userHome: setup.paths.home };
}

function settingsFile(setup: OtelSetup): string {
  return claudeSettingsPath(claudeHost(setup));
}

function homeOf(setup: OtelSetup): PriorHome {
  return priorHomeOf('claude', settingsFile(setup), LEGACY_SECTION);
}

function setClaude(setup: OtelSetup): (doc: Doc, prior: Prior) => void {
  return (doc, prior) => {
    envSet(doc, prior, CLAUDE_ENV, homeOf(setup));
  };
}

function unsetClaude(setup: OtelSetup): (doc: Doc, prior: Prior) => void {
  return (doc, prior) => {
    envUnset(doc, prior, CLAUDE_ENV, homeOf(setup));
  };
}

function detect(setup: OtelSetup): Op<boolean> {
  return hasTool(setup, CLAUDE_BINARY, claudeConfigDir(claudeHost(setup)));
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
  return mergeFile(setup, settingsFile(setup), setClaude(setup), `${NAME} telemetry env`);
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return mergeIfPresent(
    setup,
    settingsFile(setup),
    unsetClaude(setup),
    `removed ${NAME} telemetry env`,
  );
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
