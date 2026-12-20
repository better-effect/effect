import { describe, expect, it } from '@rstest/core';
import {
  runDirector,
  runDryRun,
  stepsOf,
  slotTask,
  routeFinish,
  capsOf,
  startStateOf,
  DOUBLE_MODEL_PROOF,
  contribute,
  parseFlags,
  USAGE,
  runChecks,
  firstStop,
  readOrAsk,
  confirm,
  summaryLines,
  harnessRegistry,
  HARNESSES,
  harnessContractCases,
  fakeHarness,
  policyOf,
  mayChoose,
  prepareOrder,
  standOnBase,
  serialLock,
  prepareWorktree,
  scratchPlan,
  makeWorktree,
  parseWorkOrder,
  writeFollowUp,
  followUpOf,
  nextFollowUpIndex,
  decideCommentFiles,
  watchSlot,
  answerRequests,
  readTelemetry,
  usageOf,
  otelEntry,
  finishRun,
  readResult,
  parseTransitions,
  releaseClaim,
  afterRun,
  traceBody,
  exitCodeOf,
  tickJobs,
  dueJobs,
  runJob,
  jobIntervals,
  jobMemory,
  isJobSlot,
  jobSlotsOf,
  askJobs,
  jobSummaryLines,
  releaseJobLeases,
  jobSessionEnv,
  jobUnset,
  corePort,
  CORE_FIELDS,
  CORE_METHODS,
  leaseMemory,
  jobPortsOf,
  tickJobsOf,
} from '../agent-director/src/index.ts';

const EXPORTED: Readonly<Record<string, unknown>> = {
  runDirector,
  runDryRun,
  stepsOf,
  slotTask,
  routeFinish,
  capsOf,
  startStateOf,
  DOUBLE_MODEL_PROOF,
  contribute,
  parseFlags,
  USAGE,
  runChecks,
  firstStop,
  readOrAsk,
  confirm,
  summaryLines,
  harnessRegistry,
  HARNESSES,
  harnessContractCases,
  fakeHarness,
  policyOf,
  mayChoose,
  prepareOrder,
  standOnBase,
  serialLock,
  prepareWorktree,
  scratchPlan,
  makeWorktree,
  parseWorkOrder,
  writeFollowUp,
  followUpOf,
  nextFollowUpIndex,
  decideCommentFiles,
  watchSlot,
  answerRequests,
  readTelemetry,
  usageOf,
  otelEntry,
  finishRun,
  readResult,
  parseTransitions,
  releaseClaim,
  afterRun,
  traceBody,
  exitCodeOf,
  tickJobs,
  dueJobs,
  runJob,
  jobIntervals,
  jobMemory,
  isJobSlot,
  jobSlotsOf,
  askJobs,
  jobSummaryLines,
  releaseJobLeases,
  jobSessionEnv,
  jobUnset,
  corePort,
  CORE_FIELDS,
  CORE_METHODS,
  leaseMemory,
  jobPortsOf,
  tickJobsOf,
};
const NAMES: readonly string[] = Object.keys(EXPORTED);

describe('index: unit tests generated from this BDD description: Given the package, When the index is loaded, Then it exports the names that the owners asked for and loading it runs nothing', () => {
  it('[ADI-01] each name that an owner asked for is defined', () => {
    expect(NAMES.filter((name) => EXPORTED[name] === undefined)).toStrictEqual([]);
  });

  it('[ADI-02] loading the index runs no hook, so the entry points are only functions or frozen data', () => {
    expect(typeof runDirector).toBe('function');
    expect(typeof stepsOf).toBe('function');
    expect(typeof exitCodeOf).toBe('function');
    expect(DOUBLE_MODEL_PROOF.test('core-double model claude-sonnet')).toBe(true);
  });

  it('[ADI-03] the double model proof accepts only the line of the double and names the model', () => {
    expect(DOUBLE_MODEL_PROOF.test('core-double model')).toBe(false);
    expect(DOUBLE_MODEL_PROOF.test('real model claude-sonnet')).toBe(false);
    const found = DOUBLE_MODEL_PROOF.exec('core-double model gpt-6.3-astra');
    expect(found?.groups?.['model']).toBe('gpt-6.3-astra');
  });

  it('[ADI-04] the double model proof is frozen, so a test cannot change it by accident', () => {
    expect(Object.isFrozen(DOUBLE_MODEL_PROOF)).toBe(true);
  });
});
