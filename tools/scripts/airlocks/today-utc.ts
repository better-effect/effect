export const DAY_LENGTH = 'YYYY-MM-DD'.length;

export function todayUtc(): string {
  return new Date().toISOString().slice(0, DAY_LENGTH);
}
