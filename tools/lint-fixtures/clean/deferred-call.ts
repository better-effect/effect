interface Scheduler {
  readonly after: (task: () => void, delay: number) => number;
  readonly repeat: (task: () => void, delay: number) => number;
}

export const later = (task: () => void, scheduler: Scheduler): number => scheduler.after(task, 10);
export const every = (task: () => void, scheduler: Scheduler): number => scheduler.repeat(task, 10);
