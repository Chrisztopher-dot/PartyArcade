import type { Language } from '../types.js';

export interface WordCategory {
  category: string;
  words: string[];
}

export const IMPOSTER_WORDS: Record<Language, WordCategory[]> = {
  sv: [
    {
      category: 'Mat & Dryck',
      words: ['Kanelbulle', 'Köttbullar', 'Tacos', 'Sushi', 'Pizza', 'Semla', 'Våffla', 'Smörgåstårta', 'Ramen', 'Glass'],
    },
    {
      category: 'Platser',
      words: ['Flygplats', 'Bibliotek', 'Sjukhus', 'Biograf', 'Bastu', 'Strand', 'Museum', 'IKEA', 'Tunnelbana', 'Nöjespark'],
    },
    {
      category: 'Yrken',
      words: ['Brandman', 'Pilot', 'Kock', 'Utvecklare', 'Astronaut', 'Tandläkare', 'Domare', 'Fotograf', 'Barista', 'Arkitekt'],
    },
    {
      category: 'Djur',
      words: ['Pingvin', 'Giraff', 'Älg', 'Delfin', 'Bläckfisk', 'Kameleont', 'Igelkott', 'Känguru', 'Flamingo', 'Varg'],
    },
    {
      category: 'Sporter & Hobby',
      words: ['Padel', 'Bowling', 'Schack', 'Klättring', 'Surfing', 'Skidåkning', 'Discgolf', 'Karaoke', 'Fiske', 'Cykling'],
    },
  ],
  en: [
    {
      category: 'Food & Drink',
      words: ['Pizza', 'Sushi', 'Tacos', 'Pancakes', 'Croissant', 'Ramen', 'Cheesecake', 'Espresso', 'Popcorn', 'Burrito'],
    },
    {
      category: 'Places',
      words: ['Airport', 'Library', 'Hospital', 'Cinema', 'Sauna', 'Beach', 'Museum', 'Subway', 'Theme Park', 'Bakery'],
    },
    {
      category: 'Jobs',
      words: ['Firefighter', 'Pilot', 'Chef', 'Developer', 'Astronaut', 'Dentist', 'Referee', 'Photographer', 'Barista', 'Architect'],
    },
    {
      category: 'Animals',
      words: ['Penguin', 'Giraffe', 'Moose', 'Dolphin', 'Octopus', 'Chameleon', 'Hedgehog', 'Kangaroo', 'Flamingo', 'Wolf'],
    },
    {
      category: 'Sports & Hobbies',
      words: ['Bowling', 'Chess', 'Climbing', 'Surfing', 'Skiing', 'Karaoke', 'Fishing', 'Cycling', 'Tennis', 'Archery'],
    },
  ],
};

export const DRAW_WORDS: Record<Language, WordCategory[]> = {
  sv: [
    {
      category: 'Vardag',
      words: ['Cykel', 'Paraply', 'Kaffekopp', 'Ryggsäck', 'Glasögon', 'Sax', 'Tandborste', 'Nyckel', 'Lampa', 'Stol'],
    },
    {
      category: 'Mat',
      words: ['Banan', 'Kanelbulle', 'Pizza', 'Glass', 'Morot', 'Äpple', 'Hamburgare', 'Tårta', 'Vattenmelon', 'Korv'],
    },
    {
      category: 'Natur & Djur',
      words: ['Katt', 'Hund', 'Sol', 'Regnbåge', 'Vulkan', 'Fjäril', 'Pingvin', 'Älg', 'Haj', 'Blomma'],
    },
    {
      category: 'Teknik & Spel',
      words: ['Dator', 'Robot', 'Raket', 'Hörlurar', 'Joystick', 'Kamera', 'Mobiltelefon', 'Satellit', 'Klocka', 'Drönare'],
    },
  ],
  en: [
    {
      category: 'Everyday',
      words: ['Bicycle', 'Umbrella', 'Coffee Cup', 'Backpack', 'Glasses', 'Scissors', 'Toothbrush', 'Key', 'Lamp', 'Chair'],
    },
    {
      category: 'Food',
      words: ['Banana', 'Pizza', 'Ice Cream', 'Carrot', 'Apple', 'Burger', 'Birthday Cake', 'Watermelon', 'Donut', 'Pretzel'],
    },
    {
      category: 'Nature & Animals',
      words: ['Cat', 'Dog', 'Sun', 'Rainbow', 'Volcano', 'Butterfly', 'Penguin', 'Shark', 'Flower', 'Cactus'],
    },
    {
      category: 'Tech & Games',
      words: ['Laptop', 'Robot', 'Rocket', 'Headphones', 'Joystick', 'Camera', 'Smartphone', 'Satellite', 'Watch', 'Drone'],
    },
  ],
};

export function pickRandomImposterWord(language: Language): { category: string; word: string } {
  const list = IMPOSTER_WORDS[language];
  const cat = list[Math.floor(Math.random() * list.length)];
  const word = cat.words[Math.floor(Math.random() * cat.words.length)];
  return { category: cat.category, word };
}

export function pickRandomDrawWord(
  language: Language,
  exclude: string[] = []
): { category: string; word: string } {
  const list = DRAW_WORDS[language];
  const all = list.flatMap((c) => c.words.map((word) => ({ category: c.category, word })));
  const pool = all.filter((item) => !exclude.includes(item.word));
  const target = pool.length > 0 ? pool : all;
  return target[Math.floor(Math.random() * target.length)];
}

/**
 * Build an underscore hint with optional progressive revealed letter indices.
 * Never reveals spaces as underscores.
 */
export function buildWordHint(word: string, revealedIndices: number[] = []): string {
  const revealed = new Set(revealedIndices);
  return word
    .split('')
    .map((ch, idx) => {
      if (ch === ' ') return '   ';
      if (ch === '-') return '-';
      return revealed.has(idx) ? ch.toUpperCase() : '_';
    })
    .join(' ');
}

/** Pick one unrevealed letter index without exposing the full word (keeps >=1 hidden for short words). */
export function pickNextRevealIndex(word: string, revealedIndices: number[]): number | null {
  const already = new Set(revealedIndices);
  const candidates: number[] = [];
  for (let i = 0; i < word.length; i++) {
    if (word[i] !== ' ' && word[i] !== '-' && !already.has(i)) {
      candidates.push(i);
    }
  }
  // Never reveal the entire word via hints
  if (candidates.length <= 2) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}
