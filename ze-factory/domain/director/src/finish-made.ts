import type { EffectKind, WorkOrder } from '@better-effect/zf-model/internal/documents.ts';
import type { Held } from './finish-common.ts';
import type { FinishDeps, MadeResult } from './finish-types.ts';

function kindsOf(made: MadeResult): readonly EffectKind[] {
  return [...new Set(made.effects.map((effect) => effect.kind))];
}

export function madeOrderOf(d: FinishDeps, held: Held, made: MadeResult): WorkOrder | undefined {
  const state = held.run.state;
  if (state === 'job') return undefined;
  return {
    version: 1,
    runId: held.run.runId,
    agentId: held.slot.agentId,
    model: held.slot.model,
    vendor: held.slot.vendor,
    repository: d.repository,
    mainClone: d.mainClone,
    mainSha: '',
    issue: { number: held.run.issue, title: '', url: '' },
    state,
    round: null,
    pull: null,
    worktree: null,
    runDir: held.run.runDir,
    resultFile: '',
    resultSchema: '',
    entry: { kind: 'route', path: held.run.entry ?? '', line: made.routeLine },
    facts: {
      stageLabel: '',
      newestMarker: null,
      mergeState: null,
      failedChecks: [],
      runningChecks: 0,
      frozenSha: null,
      independence: null,
      blockers: [],
      continues: null,
    },
    inputs: [],
    allowedEffects: kindsOf(made),
    limits: { inputRounds: 5, gateRounds: 3 },
    rules: [],
  };
}
