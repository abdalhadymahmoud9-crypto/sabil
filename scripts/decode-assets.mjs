// Build step: turns the base64 text files in assets-b64/ into binary files in public/assets/sabil/.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('public/assets/sabil', { recursive: true });
for (const f of readdirSync('assets-b64')) {
  if (!f.endsWith('.b64')) continue;
  writeFileSync('public/assets/sabil/' + f.slice(0, -4), Buffer.from(readFileSync('assets-b64/' + f, 'utf8').trim(), 'base64'));
}
