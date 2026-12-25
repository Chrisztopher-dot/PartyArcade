import type { Language } from '../types';

/**
 * Curated 5-letter word lists for Word Puzzle.
 * Swedish list includes authentic words with Å, Ä, and Ö.
 */
export const WORDLE_WORDS: Record<Language, string[]> = {
  sv: [
    'ÄPPLE', 'FÅGEL', 'SKÅNE', 'GRÄNS', 'GÅVOR', 'HÄLSA', 'LÅNGA', 'MÄRKA', 'MÅNGA', 'NÄSTA',
    'RÄDDA', 'SKÖNA', 'SMÅTT', 'SPÅRA', 'STÄDA', 'TRÄNA', 'VÄNTA', 'VÅGAR', 'ÄNDRA', 'ÖPPEN',
    'BRÄDA', 'FRÅGA', 'FLÖDE', 'DRÄKT', 'HÖSTA', 'BÖRJA', 'KÄNNA', 'BLÅSA', 'KÄMPA', 'KVÄLL',
    'SNÄLL', 'HJÄLP', 'GRÖNT', 'BRÖST', 'KÖPER', 'LÖSEN', 'BÄNKA', 'BÄSTA', 'MÖTER', 'LÄSER',
    'SÄGER', 'FÅNGA', 'HÄMTA', 'ÅLDER', 'ÖNSKA', 'VÄRME', 'BANAN', 'CYKEL', 'ENKEL', 'FISKA',
    'FRISK', 'GLADA', 'KARTA', 'KLART', 'KNAPP', 'KRANS', 'LAMPA', 'LIVET', 'LJUST', 'LYCKA',
    'MODIG', 'MUSIK', 'MÅNAD', 'NYHET', 'PENNA', 'PIZZA', 'PLATS', 'PRATA', 'REGNA', 'RESOR',
    'SEGEL', 'SISTA', 'SKOLA', 'SLUTA', 'SNABB', 'SOLEN', 'SPELA', 'STARK', 'STORA', 'STOLT',
    'SVART', 'TANKA', 'TIDEN', 'TRYGG', 'UNDRA', 'VINNA',
  ].filter((w) => w.length === 5 && /^[A-ZÅÄÖ]{5}$/.test(w)),
  en: [
    'APPLE', 'BRAIN', 'BRAVE', 'BRICK', 'CLOUD', 'CRANE', 'CREAM', 'DANCE', 'DREAM', 'EARTH',
    'ELITE', 'EMBER', 'FLAME', 'FLASH', 'FLINT', 'FOCUS', 'FRAME', 'FRESH', 'FROST', 'GAMES',
    'GHOST', 'GIANT', 'GLIDE', 'GLOBE', 'GRACE', 'GRADE', 'GRAND', 'GRAPE', 'GREEN', 'HAPPY',
    'HEART', 'HONEY', 'HOUSE', 'INDEX', 'INPUT', 'JELLY', 'JUICE', 'KNACK', 'LASER', 'LAUGH',
    'LEARN', 'LEVEL', 'LIGHT', 'LIMIT', 'LOGIC', 'LUCKY', 'MAGIC', 'MATCH', 'METAL', 'MODEL',
    'MONEY', 'MUSIC', 'NERDY', 'NIGHT', 'NORTH', 'OCEAN', 'ORBIT', 'PANEL', 'PARTY', 'PEACE',
    'PIXEL', 'PLANE', 'PLANT', 'PLATE', 'PLAYS', 'POWER', 'PRESS', 'PRIZE', 'PULSE', 'QUERY',
    'QUICK', 'QUIET', 'RADIO', 'RAPID', 'REACT', 'REDIS', 'RESET', 'RETRO', 'RIVER', 'ROBOT',
    'ROUTE', 'ROYAL', 'SCALE', 'SCORE', 'SHARP', 'SHIFT', 'SHINE', 'SMART', 'SMILE', 'SMOKE',
    'SOLAR', 'SOLID', 'SOUND', 'SPACE', 'SPARK', 'SPEED', 'SPELL', 'STACK', 'STAGE', 'START',
    'STATE', 'STEAM', 'STORM', 'STORY', 'STYLE', 'SUNNY', 'SUPER', 'SWEET', 'SWIFT', 'TABLE',
    'THINK', 'TIMER', 'TITLE', 'TOKEN', 'TOUCH', 'TOWER', 'TRACK', 'TRAIN', 'TREND', 'TRUST',
    'TURBO', 'ULTRA', 'UNION', 'UNITY', 'VALUE', 'VIDEO', 'VIRAL', 'VOICE', 'WATCH', 'WATER',
    'WORLD', 'WRITE', 'YOUTH', 'ZEBRA',
  ].filter((w) => w.length === 5 && /^[A-Z]{5}$/.test(w)),
};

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
