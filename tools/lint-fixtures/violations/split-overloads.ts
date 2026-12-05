export interface Picker {
  pick(value: string): string;
  other(): void;
  pick(value: number): number;
}
