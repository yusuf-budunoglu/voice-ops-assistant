// Polish text helpers: normalisation and a crude stemmer, good enough for keyword search.
const DIACRITICS = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

export function fold(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (c) => DIACRITICS[c]);
}

const STOP = new Set(
  'a i w z o na do od za po we ze ze sie to jest sa jak co czy nie tak ale lub oraz dla przy pod nad przez ten ta te tego tej tym mi mnie ci prosze moze jaki jaka jakie ile kiedy gdzie the and of to'.split(' ')
);

export function tokens(s) {
  return fold(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t));
}

// Polish is heavily inflected ("karnet", "karnetu", "karnetem"); a prefix stem keeps the recall reasonable.
export function stem(t) {
  return t.length > 6 ? t.slice(0, 6) : t;
}

export function stems(s) {
  return tokens(s).map(stem);
}
