declare function work(): void;

export function run(): number {
  try {
    work();
  } finally {
    return 1;
  }
}
