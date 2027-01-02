export const later = (task: () => void): number => setTimeout(task, 10);
export const every = (task: () => void): number => setInterval(task, 10);
