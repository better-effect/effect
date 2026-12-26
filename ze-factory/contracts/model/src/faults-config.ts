export interface FaultsConfig {
  readonly retryWaitsSeconds: readonly number[];
  readonly requeues: number;
  readonly requeueSeconds: number;
  readonly requeueUntilRepeat?: boolean;
  readonly generateTries?: number;
  readonly keepMainOutputs?: boolean;
  readonly mergeMainInRun?: boolean;
  readonly waitForLimit?: boolean;
  readonly testsAfterMain?: boolean;
}

export const FAULTS_OFF: FaultsConfig = Object.freeze({
  retryWaitsSeconds: Object.freeze([]),
  requeues: 0,
  requeueSeconds: 60,
  generateTries: 0,
});
