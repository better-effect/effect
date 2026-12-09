export type Light = 'red' | 'green' | 'blue';

export function lightName(light: Light): string {
  switch (light) {
    case 'red':
      return 'Red';
    case 'green':
      return 'Green';
    case 'blue':
      return 'Blue';
    default:
      return light satisfies never;
  }
}

export function lightCode(light: Light): number {
  switch (light) {
    case 'red':
      return 1;
    case 'green':
      return 2;
    case 'blue':
      return 3;
    default:
      return 0;
  }
}

export function codeOf(text: string): number {
  switch (text) {
    case 'a':
      return 1;
    default:
      return 0;
  }
}
