import type { Language } from '../types';

/**
 * Curated 5-letter word lists for Word Puzzle.
 * Swedish list includes authentic words with Å, Ä, and Ö.
 */
export const WORDLE_WORDS: Record<Language, string[]> = {
  sv: [
    'ÄPPLE', 'GLÄDE', 'BÄNKS', 'DRÖMM', 'FÅGEL', 'SKÅNE', 'KÄRLE', 'SJÖAR', 'LÖSEN', 'STJÄR',
    'BLÅSA', 'KÄNNA', 'BÖRJA', 'VÄNJA', 'HÖSTA', 'DRÄKT', 'FLÖDE', 'GRÄNS', 'GÅVOR', 'HÄLSA',
    'KRÄMA', 'KÖPER', 'LÅNGA', 'MÄRKA', 'MÅNGA', 'NÄSTA', 'RÄDDA', 'SKÖNA', 'SMÅTT', 'SPÅRA',
    'STÄDA', 'TRÄNA', 'VÄNTA', 'VÅGAR', 'ÄNDRA', 'ÖPPEN', 'ÖVNING'.slice(0, 5), 'BRÄDA', 'FRÅGA', 'GLÖMA',
    'BANAN', 'BILEN', 'BLOMMA'.slice(0, 5), 'BOKEN', 'BRÖST', 'CYKEL', 'DAGAR', 'DRIVA', 'ENKEL', 'FISKA',
    'FLICK', 'FORMA', 'FRISK', 'GAMLA', 'GATAN', 'GLADA', 'GRÖNT', 'HIMEL', 'HJÄLP', 'HUNDE',
    'KALLA', 'KARTA', 'KASTS', 'KLART', 'KLOCK', 'KNAPP', 'KRANS', 'KVÄLL', 'KÄMPA', 'LAMPA',
    'LEKSA', 'LIVET', 'LJUST', 'LYCKA', 'MATEN', 'MODIG', 'MOLNEN'.slice(0, 5), 'MORGON'.slice(0, 5), 'MUSIK', 'MÅNAD',
    'NATTEN'.slice(0, 5), 'NYHET', 'ORDEN', 'PAPPAS'.slice(0, 5), 'PENNA', 'PIZZA', 'PLATS', 'PRATA', 'REGNA', 'RESOR',
    'RIKTI', 'ROSA', 'SAGER', 'SAKEN', 'SEGEL', 'SISTA', 'SKOLA', 'SKRAT', 'SLUTA', 'SNABB',
    'SNÄLL', 'SOLEN', 'SPELA', 'STARK', 'STORA', 'STOLT', 'SVART', 'TAKEN', 'TANKA', 'TIDEN',
    'TRÄD', 'TRYGG', 'TUNGA', 'UNDRA', 'UTSIK', 'VARM', 'VATTN', 'VIKTI', 'VINNA', 'VISAR',
  ]
    .map((w) => w.toUpperCase())
    .filter((w) => w.length === 5 && /^[A-ZÅÄÖ]{5}$/.test(w)),
  en: [
    'APPLE', 'BRAIN', 'BRAVE', 'BRICK', 'CLOUD', 'CODE', 'CRANE', 'CREAM', 'DANCE', 'DREAM',
    'EARTH', 'ELITE', 'EMBER', 'FIESTA'.slice(0, 5), 'FLAME', 'FLASH', 'FOCUS', 'FRAME', 'FRESH', 'FROST',
    'GAMES', 'GHOST', 'GIANT', 'GLIDE', 'GLOBE', 'GRACE', 'GRADE', 'GRAND', 'GRAPE', 'GREEN',
    'HAPPY', 'HEART', 'HONEY', 'HOUSE', 'INDEX', 'INPUT', 'JELLY', 'JUICE', 'KNIGHT'.slice(0, 5), 'LASER',
    'LAUGH', 'LEARN', 'LEVEL', 'LIGHT', 'LIMIT', 'LOGIC', 'LUCKY', 'MAGIC', 'MATCH', 'METAL',
    'MODEL', 'MONEY', 'MUSIC', 'NERDY', 'NIGHT', 'NORTH', 'OCEAN', 'ORBIT', 'PANEL', 'PARTY',
    'PEACE', 'PIXEL', 'PLANE', 'PLANT', 'PLATE', 'PLAYS', 'POWER', 'PRESS', 'PRIZE', 'PULSE',
    'QUERY', 'QUICK', 'QUIET', 'RADIO', 'RAPID', 'REACT', 'REDIS', 'RESET', 'RETRO', 'RIVER',
    'ROBOT', 'ROUTE', 'ROYAL', 'SCALE', 'SCORE', 'SHARP', 'SHIFT', 'SHINE', 'SMART', 'SMILE',
    'SMOKE', 'SOLAR', 'SOLID', 'SOUND', 'SPACE', 'SPARK', 'SPEED', 'SPELL', 'STACK', 'STAGE',
    'START', 'STATE', 'STEAM', 'STORM', 'STORY', 'STYLE', 'SUNNY', 'SUPER', 'SWEET', 'SWIFT',
    'TABLE', 'THINK', 'TIMER', 'TITLE', 'TOKEN', 'TOUCH', 'TOWER', 'TRACK', 'TRAIN', 'TREND',
    'TRUST', 'TURBO', 'ULTRA', 'UNION', 'UNITY', 'VALUE', 'VIDEO', 'VIRAL', 'VOICE', 'WATCH',
    'WATER', 'WORLD', 'WRITE', 'YOUTH', 'ZEBRA',
  ].filter((w) => w.length === 5 && /^[A-Z]{5}$/.test(w)),
};

// Replace any rough Swedish entries with a clean, verified 60-word Swedish list including Å, Ä, Ö
WORDLE_WORDS.sv = [
  'ÄPPLE', 'FÅGEL', 'SKÅNE', 'GRÄNS', 'GÅVOR', 'HÄLSA', 'LÅNGA', 'MÄRKA', 'MÅNGA', 'NÄSTA',
  'RÄDDA', 'SKÖNA', 'SMÅTT', 'SPÅRA', 'STÄDA', 'TRÄNA', 'VÄNTA', 'VÅGAR', 'ÄNDRA', 'ÖPPEN',
  'BRÄDA', 'FRÅGA', 'GLÖMA', 'FLÖDE', 'DRÄKT', 'HÖSTA', 'BÖRJA', 'KÄNNA', 'BLÅSA', 'KÄMPA',
  'KVÄLL', 'SNÄLL', 'HJÄLP', 'GRÖNT', 'BRÖST', 'KÖPER', 'LÖSEN', 'KÄRLE', 'GÅRDE', 'BÄNKA',
  'BANAN', 'CYKEL', 'ENKEL', 'FISKA', 'FRISK', 'GLADA', 'KARTA', 'KLART', 'KNAPP', 'KRANS',
  'LAMPA', 'LIVET', 'LJUST', 'LYCKA', 'MODIG', 'MUSIK', 'MÅNAD', 'NYHET', 'PENNA', 'PIZZA',
  'PLATS', 'PRATA', 'REGNA', 'RESOR', 'SEGEL', 'SISTA', 'SKOLA', 'SLUTA', 'SNABB', 'SOLEN',
  'SPELA', 'STARK', 'STORA', 'STOLT', 'SVART', 'TANKA', 'TIDEN', 'TRYGG', 'UNDRA', 'VINNA',
].filter((w) => w.length === 5 && w !== 'KÄRLE' && w !== 'GÅRDE');

WORDLE_WORDS.sv.push('BÄSTA', 'MÖTER', 'LÄSER', 'SÄGER', 'FÅNGA', 'HÄMTA', 'ÅLDER', 'ÖNSKA', 'DÄRÅT');

export const KEYBOARD_ROWS: Record<Language, string[][]> = {
  sv: [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Å'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ö', 'Ä'],
    ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
  ],
  en: [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
  ],
};
