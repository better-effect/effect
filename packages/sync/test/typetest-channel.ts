import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import type { Channel, Receiver, Sender } from '../src/index.ts';
import { channel } from '../src/index.ts';

declare const made: Channel<number>;
declare const signal: AbortSignal;

export const asSender = (queue: Channel<number>): Sender<number> => queue;

export const asReceiver = (queue: Channel<number>): Receiver<number> => queue;

export const literalSender = (queue: Sender<number>): Sender<1> => queue;

export const nullable = (): Channel<string | null> =>
  channel<string | null>(0, { overflow: 'slide' });

export const acceptedReceive = (queue: Channel<number>): void => {
  expectEqual<Awaited<ReturnType<typeof queue.receive>>, number | undefined>();
  expectEqual<ReturnType<typeof queue.tryReceiveAll>, number[]>();
  expectEqual<typeof queue.closeReason, unknown>();
};

export const missingCapacity = (): void => {
  // @ts-expect-error -- [channel:15] [regression] capacity is required
  void channel<number>();
};

export const optionsAsCapacity = (): void => {
  // @ts-expect-error -- [channel:15] [regression] capacity is a number, not an options object
  void channel<number>({ capacity: 1 });
};

export const undefinedItem = (): void => {
  // @ts-expect-error -- [channel:15] [regression] undefined is not an item
  void channel<string | undefined>(1);
};

export const undefinedSender = (): void => {
  // @ts-expect-error -- [channel:15] [regression] a sender cannot carry undefined
  void (channel<number>(1) satisfies Sender<number | undefined>);
};

export const undefinedReceiver = (): void => {
  // @ts-expect-error -- [channel:15] [regression] a receiver cannot carry undefined
  void (channel<number>(1) satisfies Receiver<number | undefined>);
};

export const nullWrite = (): void => {
  // @ts-expect-error -- [channel:15] [regression] a number channel cannot accept null
  void (channel<number>(1) satisfies Sender<number | null>);
};

export const suspendOverflow = (): void => {
  // @ts-expect-error -- [channel:15] [regression] suspend is not an overflow
  void channel<number>(1, { overflow: 'suspend' });
};

export const bareSignal = (): void => {
  // @ts-expect-error -- [channel:15] [regression] send takes options, not a bare signal
  void made.send(1, signal);
};

export const readFail = (): void => {
  // @ts-expect-error -- [channel:15] [regression] a channel has no fail
  void made.fail;
};

export const readPeek = (): void => {
  // @ts-expect-error -- [channel:15] [regression] a channel has no peek
  void made.peek;
};
