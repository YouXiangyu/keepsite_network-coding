// Regenerate the shared, toneless search dictionary from the version pinned in package-lock.json.
import { readFile, writeFile } from 'node:fs/promises';
import { pinyin } from 'pinyin-pro';

const upstream = new URL('../node_modules/pinyin-pro/', import.meta.url);
const destination = new URL('../src/features/tickets/dictionary/', import.meta.url);
const wordsByReading = new Map();
function add(word) {
  const reading = pinyin(word, { toneType: 'none', type: 'array' }).join(' ');
  const words = wordsByReading.get(reading) ?? [];
  words.push(word);
  wordsByReading.set(reading, words);
}

const dictionary = async size => (await import(new URL(`dist/esm/data/dict${size}.mjs`, upstream))).default;
const singles = await dictionary(1);
singles.NumberDICT.forEach((_, index) => add(String.fromCharCode(index)));
for (const char of singles.StringDICT.keys()) add(char);
for (const size of [2, 3, 4, 5]) {
  for (const word of Object.keys(await dictionary(size))) add(word);
}

const rows = Array.from(wordsByReading, ([reading, words]) => JSON.stringify([reading, words.join(' ')]));
await writeFile(new URL('ticket-pinyin.json', destination), '[\n' + rows.join(',\n') + '\n]\n');
await writeFile(new URL('pinyin-pro-LICENSE.txt', destination), await readFile(new URL('LICENSE', upstream)));
