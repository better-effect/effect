export type Light = 'red' | 'green' | 'blue';

export function lightCode(light: Light): number {
  switch (light) {
    case 'red':
      return 1;
    default:
      return 0;
  }
}
