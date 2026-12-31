export interface HangWatch {
  readonly checkMs: number;
  readonly pollMs: number;
  readonly read: () => string | undefined;
  readonly isDone: () => boolean;
  readonly sleep: (ms: number) => Promise<void>;
}

async function waitOneCheck(watch: HangWatch): Promise<void> {
  const polls = Math.max(1, Math.ceil(watch.checkMs / watch.pollMs));
  for (let poll = 0; poll < polls && !watch.isDone(); poll += 1) {
    await watch.sleep(watch.pollMs);
  }
}

export async function endsInHang(watch: HangWatch): Promise<boolean> {
  let seen = watch.read();
  while (!watch.isDone()) {
    await waitOneCheck(watch);
    if (watch.isDone()) return false;
    const now = watch.read();
    if (now !== undefined && now === seen) return true;
    seen = now;
  }
  return false;
}
