export interface Fix {
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface Plan {
  readonly messageId: string;
  readonly auto: boolean;
  readonly fix?: Fix;
}

export function fallbackClock(): Plan {
  return { messageId: 'fallbackClock', auto: false };
}
