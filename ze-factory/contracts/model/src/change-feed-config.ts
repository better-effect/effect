export interface ChangeFeedConfig {
  readonly enabled: boolean;
  readonly everySeconds: number;
  readonly maxAgeSeconds: number;
}

export const DEFAULT_CHANGE_FEED: ChangeFeedConfig = Object.freeze({
  enabled: false,
  everySeconds: 15,
  maxAgeSeconds: 600,
});
