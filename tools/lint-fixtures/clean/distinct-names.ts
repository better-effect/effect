export interface Item {
  readonly id: number;
}

export const make = (): number => {
  const Item = 1;
  return Item;
};

export const error = 'x';

export type Handler = (error: string) => void;

export class Holder {
  private readonly size = 1;

  read(): number {
    return this.size;
  }
}

export const read = (node: { next?: { value?: number } } | undefined): number | undefined =>
  node?.next?.value;
