export interface SizeException {
  readonly repository: string;
  readonly pr: number;
  readonly issue: number;
  readonly limit: number;
  readonly decision: string;
  readonly reason: string;
}

export const SIZE_EXCEPTIONS: readonly SizeException[] = [];
