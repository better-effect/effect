declare module 'sync-helpers' {
  export enum Mode {
    Fast = 0,
    Safe = 1,
  }
  export function pick(value: object, key: string): string;
  export function count(): number;
  export function flag(): boolean;
  export function big(): bigint;
  export function nothing(): void;
  export function maybeNull(): null | undefined;
  export function mode(): Mode;
  export function branded(): string & { readonly brand: 'id' };
  export function locked(): { then: never };
  export function side(): 'left' | 'right';
}

declare module 'http-lib' {
  export function get(url: string): Promise<string>;
  export function maybe(url: string): string | PromiseLike<string>;
}

declare module 'loose-lib' {
  export enum Loose {
    A,
    B,
  }
  export function loose(): Loose;
  export function read(): unknown;
  export function never(): never;
  export function later(): { then?: () => void };
  export function build(): object;
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the rule must report an open empty object type
  export function empty(): {};
  export function shape(): { a: string };
  export function list(): string[];
  export function table(): Record<string, number>;
  export function proxy(): { inspect: () => string; [key: string]: (...args: never[]) => unknown };
  export function patterned(): { a: number; [key: `th${string}`]: () => void };
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types -- the rule must report the global Object type
  export function global(): Object;
  export function mixed(): string | { a: string };
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the rows pick the result type through the type argument
  export function generic<T>(): T;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the rows pick the result type through the type argument
  export function bounded<T extends string>(): T;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the rows pick the result type through the type argument
  export function branch<T>(): T extends string ? number : { a: 1 };
  export function trapped(): string & {
    then: (onfulfilled: (value: unknown) => unknown) => unknown;
  };
  export function promised(): number & Promise<string>;
  export function hollow(): string & { then?: never };
  export function crossed(): { then: never } & { then: () => void };
  export function indexed(): string & Record<string, () => void>;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the rows pick the result type through the type argument
  export function tagged<T>(): T & string;
}
