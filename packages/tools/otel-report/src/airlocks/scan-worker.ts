import { parentPort } from 'node:worker_threads';
import { answerMessage, jobOfMessage } from '../lean-wire.ts';
import { scanFile } from './scan-file.ts';

const port = parentPort;

if (port !== null) {
  port.on('message', (message: unknown) => {
    const job = jobOfMessage(message);
    if (job === undefined) {
      port.close();
      return;
    }
    port.postMessage(answerMessage(job.index, scanFile(job.value)));
  });
}
