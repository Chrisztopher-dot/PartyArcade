import type { Language, TriviaQuestion } from '../types.js';

export interface ThemePackPresetMeta {
  id: string;
  emoji: string;
  title: string;
}

interface ThemePackDefinition {
  id: string;
  emoji: string;
  titles: Record<Language, string>;
  keywords: string[];
  trivia: Record<Language, Array<Omit<TriviaQuestion, 'id' | 'source'>>>;
  imposter: Record<Language, string[]>;
  draw: Record<Language, string[]>;
}

const THEME_PACKS: ThemePackDefinition[] = [
  {
    id: 'pop90s',
    emoji: '📼',
    titles: { sv: '90-tal & Pop', en: '90s & Pop' },
    keywords: ['90', 'retro', 'pop', 'musik', 'music', 'nostalgi'],
    trivia: {
      sv: [
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vilken ikonisk mobiltelefontillverkare gjorde succé med modellen 3210 år 1999?',
          options: ['Ericsson', 'Nokia', 'Motorola', 'Siemens'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vad hette det svenska popbandet bakom megahiten "The Sign" (1993)?',
          options: ['Roxette', 'Ace of Base', 'The Cardigans', 'ABBA'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Vilken digital fickleksak från Japan krävde att man matade och städade efter den på 90-talet?',
          options: ['Furby', 'Tamagotchi', 'Game Boy', 'Digimon'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Vilken TV-serie om sex vänner i New York hade premiär 1994?',
          options: ['Seinfeld', 'Vänner (Friends)', 'Frasier', 'Fresh Prince'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Vilken spelkonsol lanserades av Sony för första gången i Europa 1995?',
          options: ['Nintendo 64', 'PlayStation', 'Sega Saturn', 'Dreamcast'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'hard',
          question: 'Vilket år lanserades musiktjänsten Napster?',
          options: ['1996', '1998', '1999', '2001'],
          correctIndex: 2,
        },
      ],
      en: [
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Which company launched the iconic 3210 mobile phone in 1999?',
          options: ['Ericsson', 'Nokia', 'Motorola', 'BlackBerry'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Which Swedish pop group topped charts worldwide with "The Sign" in 1993?',
          options: ['Roxette', 'Ace of Base', 'The Cardigans', 'Aqua'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Which handheld digital pet from Japan took over classrooms in the late 1990s?',
          options: ['Furby', 'Tamagotchi', 'Walkman', 'Polly Pocket'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Which sitcom about six friends hanging out at Central Perk premiered in 1994?',
          options: ['Seinfeld', 'Friends', 'Frasier', 'Cheers'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Which console marked Sony’s debut in the home gaming market in 1994/1995?',
          options: ['Nintendo 64', 'PlayStation', 'Sega Saturn', 'GameCube'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'hard',
          question: 'In what year did the peer-to-peer music sharing service Napster launch?',
          options: ['1996', '1998', '1999', '2001'],
          correctIndex: 2,
        },
      ],
    },
    imposter: {
      sv: [
        'VHS-band',
        'CD-spelare',
        'Tamagotchi',
        'Diskett',
        'Game Boy',
        'Magväska',
        'Lava-lampa',
        'Mixtape',
        'Rollerblades',
        'Furby',
        'Modem',
        'Walkman',
      ],
      en: [
        'VHS Tape',
        'CD Player',
        'Tamagotchi',
        'Floppy Disk',
        'Game Boy',
        'Fanny Pack',
        'Lava Lamp',
        'Mixtape',
        'Rollerblades',
        'Furby',
        'Dial-Up Modem',
        'Walkman',
      ],
    },
    draw: {
      sv: [
        'Kassettband',
        'Game Boy',
        'Diskett',
        'Lava-lampa',
        'Hörlurar',
        'CD-skiva',
        'Joystick',
        'Kamera',
        'Antenn',
        'Rollerblades',
        'Teleskop',
        'Klockradio',
      ],
      en: [
        'Cassette Tape',
        'Game Boy',
        'Floppy Disk',
        'Lava Lamp',
        'Headphones',
        'CD Disc',
        'Joystick',
        'Boombox',
        'Rollerblades',
        'Pager',
        'Flip Phone',
        'Disco Ball',
      ],
    },
  },
  {
    id: 'movies',
    emoji: '🎬',
    titles: { sv: 'Film & Serier', en: 'Movies & TV' },
    keywords: ['film', 'movie', 'serie', 'tv', 'bio', 'cinema', 'oscar'],
    trivia: {
      sv: [
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vem regisserade storfilmen "Jurassic Park" (1993)?',
          options: ['James Cameron', 'Steven Spielberg', 'George Lucas', 'Ridley Scott'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vilken färgs piller väljer Neo i filmen "The Matrix"?',
          options: ['Blått', 'Rött', 'Grönt', 'Gult'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Vilken animerad film från Studio Ghibli vann Oscar för bästa animerade film 2003?',
          options: ['Min granne Totoro', 'Spirited Away', 'Prinsessan Mononoke', 'Det levande slottet'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vad heter trollkarlsskolan i böckerna och filmerna om Harry Potter?',
          options: ['Beauxbatons', 'Hogwarts', 'Durmstrang', 'Narnia'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Vilken stad utspelar sig den svenska filmserien om polisen Martin Beck huvudsakligen i?',
          options: ['Göteborg', 'Malmö', 'Stockholm', 'Uppsala'],
          correctIndex: 2,
        },
        {
          category: 'entertainment',
          difficulty: 'hard',
          question: 'Vilken film blev den första icke-engelskspråkiga att vinna Oscar för bästa film?',
          options: ['Roma', 'Parasit (Parasite)', 'Crouching Tiger', 'Amélie'],
          correctIndex: 1,
        },
      ],
      en: [
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Who directed the original "Jurassic Park" (1993)?',
          options: ['James Cameron', 'Steven Spielberg', 'George Lucas', 'Ridley Scott'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Which color pill does Neo choose to take in "The Matrix"?',
          options: ['Blue', 'Red', 'Green', 'Yellow'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'Which Studio Ghibli film won the Oscar for Best Animated Feature in 2003?',
          options: ['My Neighbor Totoro', 'Spirited Away', 'Princess Mononoke', 'Howl’s Moving Castle'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'What is the name of the wizarding school Harry Potter attends?',
          options: ['Beauxbatons', 'Hogwarts', 'Durmstrang', 'Ilvermorny'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'medium',
          question: 'In "The Lord of the Rings", what is the name of Frodo’s hometown?',
          options: ['Rivendell', 'The Shire', 'Gondor', 'Rohan'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'hard',
          question: 'Which movie became the first non-English-language film to win Best Picture at the Oscars?',
          options: ['Roma', 'Parasite', 'Life Is Beautiful', 'Amélie'],
          correctIndex: 1,
        },
      ],
    },
    imposter: {
      sv: [
        'Popcorn',
        'Regissör',
        'Röda mattan',
        'Trailer',
        'Stuntman',
        'Oscarsgala',
        'Biosalong',
        'Spoiler',
        'Cliffhanger',
        'Manus',
        'Soundtrack',
        'Plottwist',
      ],
      en: [
        'Popcorn',
        'Director',
        'Red Carpet',
        'Movie Trailer',
        'Stunt Double',
        'Oscar Trophy',
        'Cinema',
        'Spoiler',
        'Cliffhanger',
        'Screenplay',
        'Soundtrack',
        'Plot Twist',
      ],
    },
    draw: {
      sv: [
        'Popcorn',
        'Filmklappa',
        'Oscarsstatyett',
        'Biobiljett',
        'Superhjälte',
        'Trollstav',
        'Ljussabel',
        'Filmkamera',
        'Strålkastare',
        'Dracula',
        'Röda mattan',
        'Dinosaurie',
      ],
      en: [
        'Popcorn',
        'Clapperboard',
        'Oscar Trophy',
        'Movie Ticket',
        'Superhero',
        'Magic Wand',
        'Lightsaber',
        'Film Camera',
        'Spotlight',
        'Dracula',
        '3D Glasses',
        'Dinosaur',
      ],
    },
  },
  {
    id: 'tech',
    emoji: '🕹️',
    titles: { sv: 'Teknik & Gaming', en: 'Tech & Gaming' },
    keywords: ['tech', 'teknik', 'game', 'gaming', 'spel', 'kod', 'code', 'ai', 'dator'],
    trivia: {
      sv: [
        {
          category: 'science',
          difficulty: 'easy',
          question: 'Vad står förkortningen "CPU" för i en dator?',
          options: ['Central Processing Unit', 'Computer Power Utility', 'Core Program Upload', 'Control Panel Unit'],
          correctIndex: 0,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'I vilket spel skapades den svenska succén av Markus "Notch" Persson?',
          options: ['Terraria', 'Minecraft', 'Roblox', 'Fortnite'],
          correctIndex: 1,
        },
        {
          category: 'science',
          difficulty: 'medium',
          question: 'Vilken HTTP-statuskod betyder "Not Found"?',
          options: ['200', '301', '404', '500'],
          correctIndex: 2,
        },
        {
          category: 'science',
          difficulty: 'medium',
          question: 'Vilket programmeringsspråk skapades ursprungligen för webbläsare på bara 10 dagar 1995?',
          options: ['Python', 'JavaScript', 'Rust', 'Ruby'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Vad heter den italienska rörmokaren som är Nintendos mest kända maskot?',
          options: ['Sonic', 'Mario', 'Link', 'Crash'],
          correctIndex: 1,
        },
        {
          category: 'science',
          difficulty: 'hard',
          question: 'Vilket binärt tal motsvarar det decimala talet 10?',
          options: ['1001', '1010', '1100', '1110'],
          correctIndex: 1,
        },
      ],
      en: [
        {
          category: 'science',
          difficulty: 'easy',
          question: 'What does "CPU" stand for in computing?',
          options: ['Central Processing Unit', 'Computer Power Utility', 'Core Program Upload', 'Control Panel Unit'],
          correctIndex: 0,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Which blocky sandbox game was originally created by Swedish developer Notch?',
          options: ['Terraria', 'Minecraft', 'Roblox', 'Fortnite'],
          correctIndex: 1,
        },
        {
          category: 'science',
          difficulty: 'medium',
          question: 'Which HTTP status code means "Not Found"?',
          options: ['200', '301', '404', '500'],
          correctIndex: 2,
        },
        {
          category: 'science',
          difficulty: 'medium',
          question: 'Which programming language was famously prototyped for the web in 10 days in 1995?',
          options: ['Python', 'JavaScript', 'Rust', 'Ruby'],
          correctIndex: 1,
        },
        {
          category: 'entertainment',
          difficulty: 'easy',
          question: 'Who is Nintendo’s iconic mustachioed plumber mascot?',
          options: ['Sonic', 'Mario', 'Link', 'Kirby'],
          correctIndex: 1,
        },
        {
          category: 'science',
          difficulty: 'hard',
          question: 'What is the decimal number 10 written in binary?',
          options: ['1001', '1010', '1100', '1110'],
          correctIndex: 1,
        },
      ],
    },
    imposter: {
      sv: [
        'Algoritm',
        'Brandvägg',
        'Lösenord',
        'Bugg',
        'Bluetooth',
        'Mikrochip',
        'Molnet',
        'Joystick',
        'Pixel',
        'Router',
        'Server',
        'Emoji',
      ],
      en: [
        'Algorithm',
        'Firewall',
        'Password',
        'Software Bug',
        'Bluetooth',
        'Microchip',
        'The Cloud',
        'Joystick',
        'Pixel',
        'Wi-Fi Router',
        'Server',
        'Emoji',
      ],
    },
    draw: {
      sv: [
        'Tangentbord',
        'Datormus',
        'Mikrochip',
        'Robot',
        'Wi-Fi-router',
        'Drönare',
        'USB-sticka',
        'VR-glasögon',
        'Raket',
        'Satellit',
        'Laptop',
        'Batteri',
      ],
      en: [
        'Keyboard',
        'Computer Mouse',
        'Microchip',
        'Robot',
        'Wi-Fi Router',
        'Drone',
        'USB Stick',
        'VR Headset',
        'Rocket',
        'Satellite',
        'Laptop',
        'Battery',
      ],
    },
  },
  {
    id: 'fika',
    emoji: '☕',
    titles: { sv: 'Mat & Fika', en: 'Food & Fika' },
    keywords: ['mat', 'food', 'fika', 'kaffe', 'coffee', 'baka', 'eat', 'kök'],
    trivia: {
      sv: [
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Vilket datum firas Kanelbullens dag i Sverige varje år?',
          options: ['1 maj', '4 oktober', '6 november', '13 december'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Vilket land kommer maträtten sushi ursprungligen ifrån?',
          options: ['Kina', 'Sydkorea', 'Japan', 'Thailand'],
          correctIndex: 2,
        },
        {
          category: 'culture',
          difficulty: 'medium',
          question: 'Vad är huvudingrediensen i den mexikanska dippen guacamole?',
          options: ['Tomat', 'Avokado', 'Paprika', 'Majs'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Vilket bakverk fylls traditionellt med mandelmassa och vispad grädde på fettisdagen?',
          options: ['Prinsesstårta', 'Semla', 'Mazarin', 'Dammsugare'],
          correctIndex: 1,
        },
        {
          category: 'science',
          difficulty: 'medium',
          question: 'Vilken krydda anses vara världens dyraste per gram?',
          options: ['Kardemumma', 'Vanilj', 'Saffran', 'Kanel'],
          correctIndex: 2,
        },
        {
          category: 'geography',
          difficulty: 'hard',
          question: 'Från vilken italiensk stad kommer pizzan Margherita?',
          options: ['Rom', 'Neapel', 'Milano', 'Florens'],
          correctIndex: 1,
        },
      ],
      en: [
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'On which date is Cinnamon Bun Day celebrated every year in Sweden?',
          options: ['May 1', 'October 4', 'November 6', 'December 13'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'Which country is the birthplace of modern sushi?',
          options: ['China', 'South Korea', 'Japan', 'Thailand'],
          correctIndex: 2,
        },
        {
          category: 'culture',
          difficulty: 'easy',
          question: 'What is the main ingredient in guacamole?',
          options: ['Tomato', 'Avocado', 'Lime', 'Corn'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'medium',
          question: 'Which spice is famously the most expensive in the world by weight?',
          options: ['Cardamom', 'Vanilla', 'Saffron', 'Nutmeg'],
          correctIndex: 2,
        },
        {
          category: 'geography',
          difficulty: 'medium',
          question: 'Which Italian city is the birthplace of the Margherita pizza?',
          options: ['Rome', 'Naples', 'Milan', 'Florence'],
          correctIndex: 1,
        },
        {
          category: 'culture',
          difficulty: 'medium',
          question: 'Which country consumes the most coffee per capita in the world?',
          options: ['United States', 'Italy', 'Finland', 'Brazil'],
          correctIndex: 2,
        },
      ],
    },
    imposter: {
      sv: [
        'Kanelbulle',
        'Espresso',
        'Semla',
        'Prinsesstårta',
        'Våffla',
        'Chokladboll',
        'Smörgåstårta',
        'Pannkaka',
        'Croissant',
        'Macaron',
        'Kladdkaka',
        'Bryggkaffe',
      ],
      en: [
        'Cinnamon Bun',
        'Espresso',
        'Pancakes',
        'Cheesecake',
        'Waffle',
        'Brownie',
        'Tiramisu',
        'Bagel',
        'Croissant',
        'Macaron',
        'Doughnut',
        'Matcha Latte',
      ],
    },
    draw: {
      sv: [
        'Kanelbulle',
        'Kaffekopp',
        'Våffla',
        'Tekanna',
        'Tårta',
        'Glasspinne',
        'Donut',
        'Croissant',
        'Pizza',
        'Avokado',
        'Visp',
        'Stekpanna',
      ],
      en: [
        'Cinnamon Bun',
        'Coffee Cup',
        'Waffle',
        'Teapot',
        'Birthday Cake',
        'Popsicle',
        'Donut',
        'Croissant',
        'Pizza',
        'Avocado',
        'Whisk',
        'Frying Pan',
      ],
    },
  },
];

export function listThemePackPresets(language: Language): ThemePackPresetMeta[] {
  return THEME_PACKS.map((p) => ({
    id: p.id,
    emoji: p.emoji,
    title: p.titles[language],
  }));
}

export function findThemePackById(presetId: string): ThemePackDefinition | undefined {
  return THEME_PACKS.find((p) => p.id === presetId);
}

export function findThemePackByTopic(topic: string): ThemePackDefinition | undefined {
  const lower = topic.toLowerCase();
  return THEME_PACKS.find((p) => p.keywords.some((kw) => lower.includes(kw)));
}

export function buildLocalPresetPack(params: {
  presetId: string;
  language: Language;
  kind: 'trivia' | 'imposter' | 'draw';
  amount: number;
}): {
  topic: string;
  questions?: TriviaQuestion[];
  words?: string[];
} | null {
  const pack = findThemePackById(params.presetId);
  if (!pack) return null;

  const topic = pack.titles[params.language];
  if (params.kind === 'trivia') {
    const base = pack.trivia[params.language];
    const limit = Math.max(1, Math.min(params.amount, base.length));
    const questions: TriviaQuestion[] = base.slice(0, limit).map((q, idx) => {
      const indexed = q.options.map((text, i) => ({ text, isCorrect: i === q.correctIndex }));
      for (let i = indexed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
      }
      return {
        ...q,
        options: indexed.map((item) => item.text),
        correctIndex: indexed.findIndex((item) => item.isCorrect),
        id: `preset-${pack.id}-${idx}`,
        source: 'local',
      };
    });
    return { topic, questions };
  }

  const list = params.kind === 'imposter' ? pack.imposter[params.language] : pack.draw[params.language];
  const limit = Math.max(1, Math.min(params.amount, list.length));
  return { topic, words: list.slice(0, limit) };
}
