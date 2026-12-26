import { panic } from '@better-effect/kernel';
import { QUIET_REPORT, done } from './quiet-steps.ts';
import type { Steps } from '../../src/steps.ts';

export interface FakeSteps extends Steps {
  readonly calls: readonly (keyof Steps)[];
}

export function fakeSteps(set: Partial<Steps>): FakeSteps {
  const calls: (keyof Steps)[] = [];
  const hook =
    <Input, Output>(name: keyof Steps, impl: ((input: Input) => Output) | undefined) =>
    (input: Input): Output => {
      calls.push(name);
      return impl === undefined ? panic(new Error(`fake step ${name} is not set`)) : impl(input);
    };
  return {
    calls,
    ensureSlots: hook('ensureSlots', set.ensureSlots),
    retryStart: hook('retryStart', set.retryStart),
    endSession: hook('endSession', set.endSession),
    postStartLine: hook('postStartLine', set.postStartLine),
    postEndLine: hook('postEndLine', set.postEndLine),
    beatStartLine: hook('beatStartLine', set.beatStartLine),
    followSweepLog: hook('followSweepLog', set.followSweepLog),
    sendOrder: hook('sendOrder', set.sendOrder),
    sendFollowUp: hook('sendFollowUp', set.sendFollowUp),
    answerDialog: hook('answerDialog', set.answerDialog),
    holdAll: (input) => hook('holdAll', set.holdAll ?? (() => done(new Set<string>())))(input),
    ...(set.refreshBoard === undefined
      ? {}
      : { refreshBoard: () => hook('refreshBoard', set.refreshBoard)(undefined) }),
    recoverAll: hook('recoverAll', set.recoverAll),
    claimForFreeSlots: hook('claimForFreeSlots', set.claimForFreeSlots),
    startBeat: hook('startBeat', set.startBeat),
    readTeamStop: hook('readTeamStop', set.readTeamStop),
    stopKind: hook('stopKind', set.stopKind),
    capsReached: hook('capsReached', set.capsReached),
    applyStop: hook('applyStop', set.applyStop),
    checkBreakers: hook('checkBreakers', set.checkBreakers),
    mayLiftHold: hook('mayLiftHold', set.mayLiftHold),
    drain: hook('drain', set.drain),
    stopNow: hook('stopNow', set.stopNow),
    endAll: hook('endAll', set.endAll),
    standOnBase: hook('standOnBase', set.standOnBase),
    healMainClone: hook('healMainClone', set.healMainClone),
    prepareOrder: hook('prepareOrder', set.prepareOrder),
    answerRequests: hook('answerRequests', set.answerRequests),
    watchSlot: hook('watchSlot', set.watchSlot),
    readTelemetry: hook('readTelemetry', set.readTelemetry),
    finishRun: hook('finishRun', set.finishRun),
    tickJobs: hook('tickJobs', set.tickJobs),
    selfUpdateDue: hook('selfUpdateDue', set.selfUpdateDue),
    checkNewCode: () => hook('checkNewCode', set.checkNewCode)(undefined),
    ...(set.readRules === undefined ? {} : { readRules: hook('readRules', set.readRules) }),
    ...(set.moveClone === undefined ? {} : { moveClone: hook('moveClone', set.moveClone) }),
    ...(set.roomPool === undefined ? {} : { roomPool: hook('roomPool', set.roomPool) }),
    probeHold: hook('probeHold', set.probeHold),
    postHoldEscalation: hook('postHoldEscalation', set.postHoldEscalation),
    housekeeping: hook('housekeeping', set.housekeeping ?? (() => done(QUIET_REPORT))),
    clearIfUsed: hook('clearIfUsed', set.clearIfUsed ?? (() => done('kept' as const))),
    warmStart: hook('warmStart', set.warmStart ?? (() => done('skipped' as const))),
  };
}
