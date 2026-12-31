// Sandbox entrypoint for predicted-crypto-week-02 (Node 22, stdlib only).
// The live bot runs on the entrant's own machine (node/bot.mjs); this offline
// program only copies the bind receipt to /output/PREDICTED.json.

import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
try {
  copyFileSync(join(botDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
  console.log('PREDICTED.json copied to output');
} catch (err) {
  console.error(`could not copy PREDICTED.json from ${botDir}: ${(err as Error).message}`);
  process.exit(1);
}
