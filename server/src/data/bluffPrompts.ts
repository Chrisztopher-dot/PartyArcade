import type { Language } from '../types.js';

export interface BluffPrompt {
  id: string;
  question: string;
  truth: string;
}

export const BLUFF_PROMPTS: Record<Language, BluffPrompt[]> = {
  sv: [
    {
      id: 'bluff-sv-1',
      question: 'Vad kallas en flock kråkor på engelska?',
      truth: 'A murder',
    },
    {
      id: 'bluff-sv-2',
      question: 'Vad var det allra första föremålet som någonsin skannades med en streckkod i en matbutik 1974?',
      truth: 'Ett paket tuggummi',
    },
    {
      id: 'bluff-sv-3',
      question: 'I Schweiz är det enligt lag förbjudet att bara äga ett enda exemplar av vilket husdjur?',
      truth: 'Marsvin',
    },
    {
      id: 'bluff-sv-4',
      question: 'Vad heter den officiella rädslan för att bli utan mobiltäckning eller mobiltelefon?',
      truth: 'Nomofobi',
    },
    {
      id: 'bluff-sv-5',
      question: 'Vilket oväntat föremål använde IKEA-grundaren Ingvar Kamprad som inspiration när han uppfann platta paket 1956?',
      truth: 'Ett bord vars ben inte gick in i bilen',
    },
    {
      id: 'bluff-sv-6',
      question: 'Hur många hjärtan har en bläckfisk?',
      truth: 'Tre hjärtan',
    },
    {
      id: 'bluff-sv-7',
      question: 'Vad använde människor i England som första "vattenbehållare" när guldfiskar började hållas inomhus?',
      truth: 'Vanliga dricksglas och porslinsskålar',
    },
    {
      id: 'bluff-sv-8',
      question: 'Vilken udda sport har faktiskt ett officiellt världsmästerskap som arrangeras varje år i Finland?',
      truth: 'Kärringkånk',
    },
    {
      id: 'bluff-sv-9',
      question: 'Vad kallas prickarna över bokstäverna å, ä och ö egentligen?',
      truth: 'Diakritiska tecken',
    },
    {
      id: 'bluff-sv-10',
      question: 'Vilken grönsak räknas botaniskt sett som ett bär?',
      truth: 'Gurka',
    },
    {
      id: 'bluff-sv-11',
      question: 'Vad hette Stockholms tunnelbanas allra första maskot eller smeknamn när den invigdes 1950?',
      truth: 'Tunnel-banan',
    },
    {
      id: 'bluff-sv-12',
      question: 'Vilket djur kan sova i upp till tre år i sträck utan att vakna?',
      truth: 'Snigel',
    },
    {
      id: 'bluff-sv-13',
      question: 'Vad heter världens kortaste officiella krig som utkämpades 1896 och bara varade i 38 minuter?',
      truth: 'Kriget mellan Storbritannien och Zanzibar',
    },
    {
      id: 'bluff-sv-14',
      question: 'Vad kallas plastbiten eller metallbiten längst ut på ett skosnöre?',
      truth: 'Skosnöreshylsa',
    },
    {
      id: 'bluff-sv-15',
      question: 'I vilken färg hade morötter ursprungligen innan odlare i Nederländerna gjorde dem orange?',
      truth: 'Lila och gula',
    },
  ],
  en: [
    {
      id: 'bluff-en-1',
      question: 'What was the very first product ever scanned with a barcode at a grocery checkout in 1974?',
      truth: 'A pack of chewing gum',
    },
    {
      id: 'bluff-en-2',
      question: 'In Switzerland, it is illegal to own just one of which popular household pet?',
      truth: 'A guinea pig',
    },
    {
      id: 'bluff-en-3',
      question: 'What is the official term for the fear of being without your mobile phone or signal?',
      truth: 'Nomophobia',
    },
    {
      id: 'bluff-en-4',
      question: 'What quirky sport holds an official annual World Championship in Finland?',
      truth: 'Wife carrying',
    },
    {
      id: 'bluff-en-5',
      question: 'What is the plastic or metal tip at the end of a shoelace called?',
      truth: 'An aglet',
    },
    {
      id: 'bluff-en-6',
      question: 'Which surprising animal can sleep continuously for up to three years?',
      truth: 'A snail',
    },
    {
      id: 'bluff-en-7',
      question: 'What color were most cultivated carrots originally before Dutch farmers bred them orange?',
      truth: 'Purple and yellow',
    },
    {
      id: 'bluff-en-8',
      question: 'What is the collective noun for a group of flamingos?',
      truth: 'A flamboyance',
    },
    {
      id: 'bluff-en-9',
      question: 'Instead of a fancy space pen, what simple writing tool did Soviet cosmonauts actually use in zero gravity?',
      truth: 'A grease pencil',
    },
    {
      id: 'bluff-en-10',
      question: 'Which condiment was once sold as medicine in the 1830s?',
      truth: 'Ketchup',
    },
    {
      id: 'bluff-en-11',
      question: 'The shortest war in recorded history lasted only 38 minutes in 1896 between Britain and where?',
      truth: 'Zanzibar',
    },
    {
      id: 'bluff-en-12',
      question: 'What is the dot over a lowercase letter "i" or "j" formally called?',
      truth: 'A tittle',
    },
    {
      id: 'bluff-en-13',
      question: 'Which country actually has the most pyramids in the world (over 200)?',
      truth: 'Sudan',
    },
    {
      id: 'bluff-en-14',
      question: 'What is the official national animal of Scotland?',
      truth: 'A unicorn',
    },
    {
      id: 'bluff-en-15',
      question: 'How many hearts does an octopus have?',
      truth: 'Three hearts',
    },
  ],
};

export function normalizeBluffAnswer(raw: string): string {
  return raw
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,!?;:"'()[\]{}]/g, '')
    .replace(/\s+/g, ' ');
}

/** Normalized grouping/truth-matching key that also strips leading EN/SV articles. */
export function normalizeBluffKey(raw: string): string {
  const norm = normalizeBluffAnswer(raw);
  return norm.replace(/^(?:a|an|the|en|ett)\s+/i, '').trim();
}

export function isBluffTruthMatch(rawGuess: string, rawTruth: string): boolean {
  const g = normalizeBluffKey(rawGuess);
  const t = normalizeBluffKey(rawTruth);
  return g.length > 0 && g === t;
}
