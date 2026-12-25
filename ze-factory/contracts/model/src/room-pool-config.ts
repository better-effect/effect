export interface RoomPoolConfig {
  readonly size: number;
  readonly everySeconds: number;
  readonly maxAgeMinutes: number;
  readonly minFreeGb: number;
  readonly parallel?: number;
  readonly maxSize?: number;
  readonly loadPerCore?: number;
  readonly minFreeMemoryPercent?: number;
}

export const POOL_EVERY_MIN = 5;
export const POOL_AGE_MIN = 10;
export const POOL_DISK_MIN = 1;

export const DEFAULT_ROOM_POOL: RoomPoolConfig = Object.freeze({
  size: 0,
  everySeconds: 20,
  maxAgeMinutes: 1440,
  minFreeGb: 40,
});
