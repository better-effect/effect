export type Light = 'red' | 'green' | 'blue';

export function lightName(light: Light): string {
  switch (light) {
    case 'red':
      return 'Red';
    case 'green':
      return 'Green';
  }
  return 'Blue';
}
