export interface StartConfig {
  readonly claimFirst: boolean;
  readonly boardMaxAgeMinutes: number;
  readonly savedLogin: boolean;
}

export const DEFAULT_START: StartConfig = Object.freeze({
  claimFirst: false,
  boardMaxAgeMinutes: 15,
  savedLogin: false,
});
