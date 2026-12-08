#!/usr/bin/env node
import { main } from '../src/cli.mjs';
import { realDeps } from '../src/system.mjs';

main(process.argv.slice(2), realDeps()).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`Unexpected error: ${err?.message ?? err}\nPlease report it with the command you ran.\n`);
    process.exitCode = 1;
  },
);
