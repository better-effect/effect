export interface StartConfig {
  readonly claimFirst: boolean;
  readonly claimOnReady: boolean;
  readonly boardMaxAgeMinutes: number;
  readonly savedLogin: boolean;
  readonly renewSupervisor: boolean;
  readonly healthyMinutes: number;
}

export const DEFAULT_START: StartConfig = Object.freeze({
  claimFirst: false,
  claimOnReady: false,
  boardMaxAgeMinutes: 15,
  savedLogin: false,
  renewSupervisor: false,
  healthyMinutes: 30,
});
