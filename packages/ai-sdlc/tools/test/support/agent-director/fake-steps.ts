import { panic } from '@better-effect/kernel';
import type { Steps } from '../../../agent-director/src/steps.ts';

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
    clearSession: hook('clearSession', set.clearSession),
    postStartLine: hook('postStartLine', set.postStartLine),
    postEndLine: hook('postEndLine', set.postEndLine),
    sendOrder: hook('sendOrder', set.sendOrder),
    sendFollowUp: hook('sendFollowUp', set.sendFollowUp),
    answerDialog: hook('answerDialog', set.answerDialog),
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
    prepareOrder: hook('prepareOrder', set.prepareOrder),
    followUpOf: hook('followUpOf', set.followUpOf),
    serveRequests: hook('serveRequests', set.serveRequests),
    readWatchFacts: hook('readWatchFacts', set.readWatchFacts),
    observe: hook('observe', set.observe),
    stopStuck: hook('stopStuck', set.stopStuck),
    usageOf: hook('usageOf', set.usageOf),
    parseTransitions: hook('parseTransitions', set.parseTransitions),
    finishRun: hook('finishRun', set.finishRun),
    dueJobs: hook('dueJobs', set.dueJobs),
    runJob: hook('runJob', set.runJob),
  };
}
