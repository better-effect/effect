export interface FailedCauses {
  readonly failedCauses?: readonly string[];
  readonly repeatedCause?: string | null;
}

export function causeNoted<T extends FailedCauses>(slot: T, cause: string): T {
  const held = slot.failedCauses ?? [];
  return held.includes(cause)
    ? { ...slot, repeatedCause: cause }
    : { ...slot, failedCauses: [...held, cause] };
}

export function causesCleared<T extends FailedCauses>(slot: T): T {
  return slot.failedCauses === undefined
    ? slot
    : { ...slot, failedCauses: [], repeatedCause: null };
}
