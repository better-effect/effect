import { argv, stderr, stdout } from 'node:process';
import { EXIT_PASS, run } from './plan-base-check.ts';

function writePlanBaseCheck(): number {
  const { code, lines } = run(argv.slice(2));
  if (code === EXIT_PASS) {
    stdout.write(`${lines.join('\n')}\n`);
    return EXIT_PASS;
  }
  stderr.write(`${lines.join('\n')}\n`);
  return code;
}

process.exitCode = writePlanBaseCheck();
