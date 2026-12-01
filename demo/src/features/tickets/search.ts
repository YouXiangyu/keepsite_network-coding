import dictionary from './dictionary/ticket-pinyin.json' with { type: 'json' };

type SearchForms = { fullPinyin: string; initials: string };
const formsCache = new Map<string, SearchForms>();
const readings = new Map<string, string>();
let maxWordLength = 0;
function loadDictionary() {
  if (readings.size) return;
  for (const [reading, words] of dictionary) {
    for (const word of words.split(' ')) {
      readings.set(word, reading);
      maxWordLength = Math.max(maxWordLength, word.length);
    }
  }
}

function normalize(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function formsFor(original: string): SearchForms {
  const cached = formsCache.get(original);
  if (cached) return cached;
  loadDictionary();
  let fullPinyin = '', initials = '';
  for (let offset = 0; offset < original.length;) {
    const limit = Math.min(original.length, offset + maxWordLength);
    let end = limit;
    while (end > offset && !readings.has(original.slice(offset, end))) end--;
    if (end > offset) {
      const syllables = readings.get(original.slice(offset, end))!.split(' ');
      fullPinyin += syllables.join('');
      initials += syllables.map(syllable => syllable[0]).join('');
      offset = end;
    } else {
      const character = String.fromCodePoint(original.codePointAt(offset)!);
      fullPinyin += character;
      initials += character;
      offset += character.length;
    }
  }
  const forms = { fullPinyin, initials };
  formsCache.set(original, forms);
  if (formsCache.size > 512) formsCache.delete(formsCache.keys().next().value!);
  return forms;
}

function isSubsequence(query: string, target: string): boolean {
  let offset = 0;
  for (const character of target) {
    if (character.codePointAt(0) === query.codePointAt(offset)) offset += character.length;
    if (offset === query.length) return true;
  }
  return false;
}

export function matchesTicketSearch(query: string, ...fields: string[]): boolean {
  const wanted = normalize(query);
  if (!wanted) return true;
  const originals = fields.map(normalize);
  if (originals.join('').includes(wanted)) return true;
  return originals.some(original => {
    if (isSubsequence(wanted, original)) return true;
    const { fullPinyin, initials } = formsFor(original);
    return fullPinyin.includes(wanted) || initials.includes(wanted);
  });
}
