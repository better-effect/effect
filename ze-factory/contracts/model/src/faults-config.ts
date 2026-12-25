export interface FaultsConfig {
  readonly retryWaitsSeconds: readonly number[];
  readonly requeues: number;
  readonly requeueSeconds: number;
  readonly generateTries?: number;
}

export const FAULTS_OFF: FaultsConfig = Object.freeze({
  retryWaitsSeconds: Object.freeze([]),
  requeues: 0,
  requeueSeconds: 60,
  generateTries: 0,
});
