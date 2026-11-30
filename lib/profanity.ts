const LEET_MAP: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '0': 'o',
  '$': 's',
  '5': 's',
  '7': 't',
  '+': 't',
  '8': 'b',
  '9': 'g',
};

// Add or adjust blocked slur patterns here (case-insensitive)
const SLUR_PATTERNS: RegExp[] = [
  /\bn+[i1!|]+g+[e3a@4]+r*s*\b/i,
  /\bn+[i1!|]+g+[a@4]+s*\b/i,
  /\bf+[a@4]+g+(?:[o0]+t+)?s*\b/i,
  /\bt+r+[a@4]+n+(?:n+[yi1!|]+|s+[e3]+x+u+a+l+)s*\b/i,
  /\br+[e3]+t+[a@4]+r+d+(?:[e3]+d+|s+)?\b/i,
  /\bk+[i1!|]+k+[e3]+s*\b/i,
  /\bc+h+[i1!|]+n+k+s*\b/i,
  /\bs+p+[i1!|]+c+s*\b/i,
  /\bw+[e3]+t+b+[a@4]+c+k+s*\b/i,
  /\bc+[o0]{2,}n+s*\b/i,
  /\bd+y+k+[e3]+s*\b/i,
  /\bg+[o0]{2,}k+s*\b/i,
  /\bp+[a@4]+k+[i1!|]+s*\b/i,
  /\bt+[o0]+w+[e3]+l+h+[e3]+[a@4]+d+s*\b/i,
  /\br+[a@4]+g+h+[e3]+[a@4]+d+s*\b/i,
  /\bk+y+s+\b/i,
];

function normalize(input: string): string {
  const lowered = input.toLowerCase();
  let mapped = '';
  for (const ch of lowered) {
    mapped += LEET_MAP[ch] ?? ch;
  }
  // Collapse 3+ repeated characters (e.g. "niiigga" -> "niigga")
  return mapped.replace(/(.)\1{2,}/g, '$1$1');
}

export function containsSlur(text: string): boolean {
  if (!text || !text.trim()) return false;

  const normalized = normalize(text);
  // Strip symbols between characters (e.g. "n.i.g.g.a" -> "nigga")
  const noPunctuation = normalized.replace(/[^a-z0-9\s]/g, '');
  // Collapse spaced-out single letters (e.g. "n i g g a" -> "nigga") without merging normal words
  const collapsedSpacedLetters = noPunctuation.replace(
    /\b(?:[a-z0-9]\s+){2,}[a-z0-9]\b/g,
    (match) => match.replace(/\s+/g, '')
  );

  return SLUR_PATTERNS.some(
    (pattern) =>
      pattern.test(normalized) ||
      pattern.test(noPunctuation) ||
      pattern.test(collapsedSpacedLetters)
  );
}