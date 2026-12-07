#!/usr/bin/env node
// Minecraft Java Edition Server List Ping measurement. Node.js standard library only.
// Run `node scripts/mc-ping.mjs --help` for options.

import { main } from '../src/ping-cli.mjs';

process.exitCode = await main(process.argv.slice(2));
