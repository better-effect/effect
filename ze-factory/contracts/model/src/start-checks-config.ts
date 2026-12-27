export interface StartChecksConfig {
  readonly limitSeconds: number;
  readonly fetchSeconds: number;
  readonly telemetrySeconds: number;
  readonly retries: number;
  readonly rateLimitMinutes?: number;
}

export const DEFAULT_START_CHECKS: StartChecksConfig = Object.freeze({
  limitSeconds: 60,
  fetchSeconds: 180,
  telemetrySeconds: 90,
  retries: 1,
  rateLimitMinutes: 1440,
});
