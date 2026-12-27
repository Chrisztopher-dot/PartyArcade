import type { Language, TriviaCategory, TriviaQuestion } from '../types.js';

export interface BankQuestion {
  id: string;
  category: Exclude<TriviaCategory, 'any'>;
  difficulty: 'easy' | 'medium' | 'hard';
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export const SWEDISH_TRIVIA_BANK: BankQuestion[] = [
  // Culture & Language (SV)
  {
    id: 'sv-1',
    category: 'culture',
    difficulty: 'easy',
    question: 'Vad betyder det svenska ordet "lagom"?',
    options: ['För mycket', 'Inte för mycket, inte för lite', 'Helt slut', 'Väldigt snabbt'],
    correctIndex: 1,
  },
  {
    id: 'sv-2',
    category: 'culture',
    difficulty: 'easy',
    question: 'Vilken högtid firar man i Sverige genom att dansa runt en majstång?',
    options: ['Lucia', 'Valborg', 'Midsommar', 'Trettondag jul'],
    correctIndex: 2,
  },
  {
    id: 'sv-3',
    category: 'culture',
    difficulty: 'medium',
    question: 'Vilken svensk författare skapade Pippi Långstrump?',
    options: ['Selma Lagerlöf', 'Astrid Lindgren', 'Tove Jansson', 'Elsa Beskow'],
    correctIndex: 1,
  },
  {
    id: 'sv-4',
    category: 'culture',
    difficulty: 'medium',
    question: 'Vad kallas den traditionella svenska kaffepausen med något sött?',
    options: ['Fika', 'Mellis', 'Gille', 'Kalas'],
    correctIndex: 0,
  },
  {
    id: 'sv-5',
    category: 'culture',
    difficulty: 'hard',
    question: 'Vilket år fick det svenska alfabetet formellt bokstaven W som en egen bokstav i SAOL?',
    options: ['1995', '2001', '2006', '2012'],
    correctIndex: 2,
  },
  {
    id: 'sv-6',
    category: 'culture',
    difficulty: 'easy',
    question: 'Vilken är Sveriges nationaldag?',
    options: ['1 maj', '6 juni', '24 juni', '13 december'],
    correctIndex: 1,
  },
  // Geography
  {
    id: 'sv-7',
    category: 'geography',
    difficulty: 'easy',
    question: 'Vilken är Sveriges största sjö?',
    options: ['Vättern', 'Mälaren', 'Vänern', 'Hjälmaren'],
    correctIndex: 2,
  },
  {
    id: 'sv-8',
    category: 'geography',
    difficulty: 'easy',
    question: 'Vilket land har flest öar i hela världen?',
    options: ['Indonesien', 'Norge', 'Kanada', 'Sverige'],
    correctIndex: 3,
  },
  {
    id: 'sv-9',
    category: 'geography',
    difficulty: 'medium',
    question: 'Vilken stad kallas ofta "Lilla London" i Sverige?',
    options: ['Malmö', 'Göteborg', 'Uppsala', 'Örebro'],
    correctIndex: 1,
  },
  {
    id: 'sv-10',
    category: 'geography',
    difficulty: 'medium',
    question: 'Vad heter världens längsta flod (oftast angiven tillsammans med Amazonas)?',
    options: ['Donau', 'Nilen', 'Yangtze', 'Mississippi'],
    correctIndex: 1,
  },
  {
    id: 'sv-11',
    category: 'geography',
    difficulty: 'hard',
    question: 'Vilket är världens minsta självständiga land till ytan?',
    options: ['Monaco', 'Nauru', 'Vatikanstaten', 'San Marino'],
    correctIndex: 2,
  },
  {
    id: 'sv-12',
    category: 'geography',
    difficulty: 'medium',
    question: 'Vilken ö ligger längst österut i Östersjön av dessa?',
    options: ['Öland', 'Gotland', 'Orust', 'Hisingen'],
    correctIndex: 1,
  },
  // Science & Tech
  {
    id: 'sv-13',
    category: 'science',
    difficulty: 'easy',
    question: 'Vilket kemiskt tecken har grundämnet guld?',
    options: ['Ag', 'Gd', 'Au', 'Fe'],
    correctIndex: 2,
  },
  {
    id: 'sv-14',
    category: 'science',
    difficulty: 'easy',
    question: 'Vilken planet i vårt solsystem kallas "den röda planeten"?',
    options: ['Venus', 'Mars', 'Jupiter', 'Merkurius'],
    correctIndex: 1,
  },
  {
    id: 'sv-15',
    category: 'science',
    difficulty: 'medium',
    question: 'Vem uppfann dynamiten?',
    options: ['Nikola Tesla', 'Alfred Nobel', 'Carl von Linné', 'Anders Celsius'],
    correctIndex: 1,
  },
  {
    id: 'sv-16',
    category: 'science',
    difficulty: 'medium',
    question: 'Vad mäter man med enheten Hertz (Hz)?',
    options: ['Spänning', 'Resistans', 'Frekvens', 'Tryck'],
    correctIndex: 2,
  },
  {
    id: 'sv-17',
    category: 'science',
    difficulty: 'hard',
    question: 'Hur många kromosompar har en människa normalt i varje kroppscell?',
    options: ['21', '22', '23', '24'],
    correctIndex: 2,
  },
  {
    id: 'sv-18',
    category: 'science',
    difficulty: 'easy',
    question: 'Vilket programmeringsspråk körs direkt i webbläsaren?',
    options: ['JavaScript', 'C#', 'Go', 'Rust'],
    correctIndex: 0,
  },
  // History
  {
    id: 'sv-19',
    category: 'history',
    difficulty: 'easy',
    question: 'Vilket år sjönk regalskeppet Vasa på sin jungfrufärd?',
    options: ['1528', '1628', '1728', '1828'],
    correctIndex: 1,
  },
  {
    id: 'sv-20',
    category: 'history',
    difficulty: 'medium',
    question: 'Vilket år gick Sverige över till högertrafik?',
    options: ['1957', '1967', '1972', '1977'],
    correctIndex: 1,
  },
  {
    id: 'sv-21',
    category: 'history',
    difficulty: 'medium',
    question: 'Vilket år föll Berlinmuren?',
    options: ['1985', '1987', '1989', '1991'],
    correctIndex: 2,
  },
  {
    id: 'sv-22',
    category: 'history',
    difficulty: 'hard',
    question: 'Vilken svensk kung grundade staden Göteborg år 1621?',
    options: ['Gustav Vasa', 'Gustav II Adolf', 'Karl XI', 'Karl XII'],
    correctIndex: 1,
  },
  {
    id: 'sv-23',
    category: 'history',
    difficulty: 'easy',
    question: 'Vilket år delades det allra första Nobelpriset ut?',
    options: ['1895', '1901', '1910', '1921'],
    correctIndex: 1,
  },
  // Entertainment
  {
    id: 'sv-24',
    category: 'entertainment',
    difficulty: 'easy',
    question: 'Vilken svensk popgrupp vann Eurovision Song Contest 1974 med "Waterloo"?',
    options: ['Roxette', 'Ace of Base', 'ABBA', 'Europe'],
    correctIndex: 2,
  },
  {
    id: 'sv-25',
    category: 'entertainment',
    difficulty: 'easy',
    question: 'Vilket världskänt datorspel skapades av svensken Markus "Notch" Persson?',
    options: ['Terraria', 'Minecraft', 'Roblox', 'Fortnite'],
    correctIndex: 1,
  },
  {
    id: 'sv-26',
    category: 'entertainment',
    difficulty: 'medium',
    question: 'Hur många gånger har Sverige vunnit Eurovision Song Contest (t.o.m. 2024)?',
    options: ['5', '6', '7', '8'],
    correctIndex: 2,
  },
  {
    id: 'sv-27',
    category: 'entertainment',
    difficulty: 'medium',
    question: 'Vad heter den berömda rödklädda rörmokaren i Nintendos spel?',
    options: ['Sonic', 'Link', 'Mario', 'Crash'],
    correctIndex: 2,
  },
  {
    id: 'sv-28',
    category: 'entertainment',
    difficulty: 'hard',
    question: 'Vilken svensk artist sjunger låten "Levels"?',
    options: ['Alesso', 'Avicii', 'Axwell', 'Eric Prydz'],
    correctIndex: 1,
  },
  // Sports
  {
    id: 'sv-29',
    category: 'sports',
    difficulty: 'easy',
    question: 'Hur många spelare har ett fotbollslag på planen samtidigt?',
    options: ['9', '10', '11', '12'],
    correctIndex: 2,
  },
  {
    id: 'sv-30',
    category: 'sports',
    difficulty: 'easy',
    question: 'Vilken svensk friidrottare har satt flera världsrekord i stavhopp?',
    options: ['Stefan Holm', 'Armand Duplantis', 'Daniel Ståhl', 'Christian Olsson'],
    correctIndex: 1,
  },
  {
    id: 'sv-31',
    category: 'sports',
    difficulty: 'medium',
    question: 'Hur lång är det klassiska Vasaloppet?',
    options: ['42 km', '60 km', '90 km', '100 km'],
    correctIndex: 2,
  },
  {
    id: 'sv-32',
    category: 'sports',
    difficulty: 'medium',
    question: 'I vilken sport tävlar man om Stanley Cup?',
    options: ['Basket', 'Ishockey', 'Handboll', 'Tennis'],
    correctIndex: 1,
  },
  // General
  {
    id: 'sv-33',
    category: 'general',
    difficulty: 'easy',
    question: 'Hur många dagar har ett skottår?',
    options: ['364', '365', '366', '367'],
    correctIndex: 2,
  },
  {
    id: 'sv-34',
    category: 'general',
    difficulty: 'medium',
    question: 'Vilken är världens största djurart genom tiderna?',
    options: ['Afrikansk elefant', 'Blåval', 'Jättebläckfisk', 'Spinosaurus'],
    correctIndex: 1,
  },
  {
    id: 'sv-35',
    category: 'general',
    difficulty: 'hard',
    question: 'Vilken krydda kommer från krokusblommans pistiller och är dyrast per gram?',
    options: ['Kardemumma', 'Saffran', 'Vanilj', 'Gurkmeja'],
    correctIndex: 1,
  },
  {
    id: 'sv-36',
    category: 'general',
    difficulty: 'easy',
    question: 'Hur många färger finns det i en traditionell regnbåge?',
    options: ['5', '6', '7', '8'],
    correctIndex: 2,
  },
];

export const ENGLISH_TRIVIA_BANK: BankQuestion[] = [
  // Culture & Language (EN)
  {
    id: 'en-1',
    category: 'culture',
    difficulty: 'easy',
    question: 'Which language has the largest number of native speakers in the world?',
    options: ['English', 'Spanish', 'Mandarin Chinese', 'Hindi'],
    correctIndex: 2,
  },
  {
    id: 'en-2',
    category: 'culture',
    difficulty: 'easy',
    question: 'What does the Swedish word "fika" describe?',
    options: ['A winter hike', 'A coffee break with a pastry', 'A sauna ritual', 'A summer dance'],
    correctIndex: 1,
  },
  {
    id: 'en-3',
    category: 'culture',
    difficulty: 'medium',
    question: 'Which city is famous for its iconic Opera House designed by Jørn Utzon?',
    options: ['Auckland', 'Melbourne', 'Sydney', 'Brisbane'],
    correctIndex: 2,
  },
  {
    id: 'en-4',
    category: 'culture',
    difficulty: 'medium',
    question: 'Which word is a palindrome (reads the same forwards and backwards)?',
    options: ['PLANET', 'LEVEL', 'ARCADE', 'CLOUD'],
    correctIndex: 1,
  },
  {
    id: 'en-5',
    category: 'culture',
    difficulty: 'hard',
    question: 'What is the Japanese art of repairing broken pottery with gold called?',
    options: ['Origami', 'Kintsugi', 'Ikebana', 'Bonsai'],
    correctIndex: 1,
  },
  {
    id: 'en-6',
    category: 'culture',
    difficulty: 'easy',
    question: 'In which country did the tradition of afternoon tea originate?',
    options: ['France', 'United Kingdom', 'India', 'Portugal'],
    correctIndex: 1,
  },
  // Geography
  {
    id: 'en-7',
    category: 'geography',
    difficulty: 'easy',
    question: 'What is the capital city of Canada?',
    options: ['Toronto', 'Vancouver', 'Ottawa', 'Montreal'],
    correctIndex: 2,
  },
  {
    id: 'en-8',
    category: 'geography',
    difficulty: 'easy',
    question: 'Which ocean is the largest on Earth?',
    options: ['Atlantic', 'Indian', 'Arctic', 'Pacific'],
    correctIndex: 3,
  },
  {
    id: 'en-9',
    category: 'geography',
    difficulty: 'medium',
    question: 'Which country has the most islands in the world?',
    options: ['Indonesia', 'Sweden', 'Philippines', 'Canada'],
    correctIndex: 1,
  },
  {
    id: 'en-10',
    category: 'geography',
    difficulty: 'medium',
    question: 'Mount Kilimanjaro is located in which country?',
    options: ['Kenya', 'Tanzania', 'Ethiopia', 'Uganda'],
    correctIndex: 1,
  },
  {
    id: 'en-11',
    category: 'geography',
    difficulty: 'hard',
    question: 'Which river flows through the most countries?',
    options: ['Nile', 'Amazon', 'Danube', 'Mekong'],
    correctIndex: 2,
  },
  {
    id: 'en-12',
    category: 'geography',
    difficulty: 'medium',
    question: 'What is the smallest independent state in the world?',
    options: ['Monaco', 'Vatican City', 'San Marino', 'Liechtenstein'],
    correctIndex: 1,
  },
  // Science & Tech
  {
    id: 'en-13',
    category: 'science',
    difficulty: 'easy',
    question: 'What is the chemical symbol for gold?',
    options: ['Ag', 'Gd', 'Au', 'Fe'],
    correctIndex: 2,
  },
  {
    id: 'en-14',
    category: 'science',
    difficulty: 'easy',
    question: 'Which planet is known as the Red Planet?',
    options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
    correctIndex: 1,
  },
  {
    id: 'en-15',
    category: 'science',
    difficulty: 'medium',
    question: 'Which HTTP status code means "Too Many Requests"?',
    options: ['401', '403', '429', '503'],
    correctIndex: 2,
  },
  {
    id: 'en-16',
    category: 'science',
    difficulty: 'medium',
    question: 'What does the acronym "API" stand for?',
    options: [
      'Application Programming Interface',
      'Automated Protocol Integration',
      'Advanced Packet Index',
      'Application Process Instance',
    ],
    correctIndex: 0,
  },
  {
    id: 'en-17',
    category: 'science',
    difficulty: 'hard',
    question: 'In distributed systems, what is the default port for Redis?',
    options: ['5432', '6379', '8080', '27017'],
    correctIndex: 1,
  },
  {
    id: 'en-18',
    category: 'science',
    difficulty: 'easy',
    question: 'What gas do plants primarily absorb from the atmosphere?',
    options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'],
    correctIndex: 2,
  },
  // History
  {
    id: 'en-19',
    category: 'history',
    difficulty: 'easy',
    question: 'In which year did the Berlin Wall fall?',
    options: ['1985', '1987', '1989', '1991'],
    correctIndex: 2,
  },
  {
    id: 'en-20',
    category: 'history',
    difficulty: 'medium',
    question: 'Who was the first person to walk on the Moon?',
    options: ['Buzz Aldrin', 'Neil Armstrong', 'Yuri Gagarin', 'Michael Collins'],
    correctIndex: 1,
  },
  {
    id: 'en-21',
    category: 'history',
    difficulty: 'medium',
    question: 'In which year was the first Nobel Prize awarded?',
    options: ['1895', '1901', '1912', '1920'],
    correctIndex: 1,
  },
  {
    id: 'en-22',
    category: 'history',
    difficulty: 'hard',
    question: 'Which ancient wonder was located in the city of Alexandria?',
    options: ['Colossus', 'Hanging Gardens', 'Lighthouse', 'Statue of Zeus'],
    correctIndex: 2,
  },
  {
    id: 'en-23',
    category: 'history',
    difficulty: 'easy',
    question: 'Which ship sank on its maiden voyage in 1912?',
    options: ['Lusitania', 'Titanic', 'Bismarck', 'Britannic'],
    correctIndex: 1,
  },
  // Entertainment
  {
    id: 'en-24',
    category: 'entertainment',
    difficulty: 'easy',
    question: 'Which sandbox video game was originally created in Sweden by Markus "Notch" Persson?',
    options: ['Terraria', 'Minecraft', 'Roblox', 'Valheim'],
    correctIndex: 1,
  },
  {
    id: 'en-25',
    category: 'entertainment',
    difficulty: 'easy',
    question: 'Which band won Eurovision 1974 with "Waterloo"?',
    options: ['Roxette', 'Queen', 'ABBA', 'Fleetwood Mac'],
    correctIndex: 2,
  },
  {
    id: 'en-26',
    category: 'entertainment',
    difficulty: 'medium',
    question: 'Which studio created the animated film "Spirited Away"?',
    options: ['Pixar', 'Studio Ghibli', 'DreamWorks', 'Kyoto Animation'],
    correctIndex: 1,
  },
  {
    id: 'en-27',
    category: 'entertainment',
    difficulty: 'medium',
    question: 'What is the highest-grossing movie franchise of all time?',
    options: ['Star Wars', 'Harry Potter', 'Marvel Cinematic Universe', 'James Bond'],
    correctIndex: 2,
  },
  {
    id: 'en-28',
    category: 'entertainment',
    difficulty: 'hard',
    question: 'What was the name of the first commercially successful arcade game by Atari (1972)?',
    options: ['Space Invaders', 'Pong', 'Pac-Man', 'Asteroids'],
    correctIndex: 1,
  },
  // Sports
  {
    id: 'en-29',
    category: 'sports',
    difficulty: 'easy',
    question: 'How many players per team are on the pitch in standard football (soccer)?',
    options: ['9', '10', '11', '12'],
    correctIndex: 2,
  },
  {
    id: 'en-30',
    category: 'sports',
    difficulty: 'easy',
    question: 'In which sport is the term "love" used to mean zero points?',
    options: ['Badminton', 'Tennis', 'Golf', 'Volleyball'],
    correctIndex: 1,
  },
  {
    id: 'en-31',
    category: 'sports',
    difficulty: 'medium',
    question: 'Which athlete broke the world record in pole vault multiple times representing Sweden?',
    options: ['Stefan Holm', 'Armand Duplantis', 'Daniel Ståhl', 'Renaud Lavillenie'],
    correctIndex: 1,
  },
  {
    id: 'en-32',
    category: 'sports',
    difficulty: 'medium',
    question: 'How many rings are featured on the Olympic flag?',
    options: ['4', '5', '6', '7'],
    correctIndex: 1,
  },
  // General
  {
    id: 'en-33',
    category: 'general',
    difficulty: 'easy',
    question: 'How many days are in a leap year?',
    options: ['364', '365', '366', '367'],
    correctIndex: 2,
  },
  {
    id: 'en-34',
    category: 'general',
    difficulty: 'medium',
    question: 'What is the largest animal known to have ever lived on Earth?',
    options: ['African elephant', 'Blue whale', 'Argentinosaurus', 'Megalodon'],
    correctIndex: 1,
  },
  {
    id: 'en-35',
    category: 'general',
    difficulty: 'hard',
    question: 'Which spice is harvested from the stigmas of a crocus flower?',
    options: ['Cardamom', 'Saffron', 'Turmeric', 'Vanilla'],
    correctIndex: 1,
  },
  {
    id: 'en-36',
    category: 'general',
    difficulty: 'easy',
    question: 'What color is the "E" on a standard Scrabble board or how many squares are on a chessboard?',
    options: ['56', '60', '64', '72'],
    correctIndex: 2,
  },
];

// Clean up question en-36 wording
ENGLISH_TRIVIA_BANK[35].question = 'How many squares are on a standard chessboard?';

function shuffleQuestionOptions(q: Omit<TriviaQuestion, 'source'>): TriviaQuestion {
  const indexed = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  return {
    id: q.id,
    category: q.category,
    difficulty: q.difficulty,
    question: q.question,
    options: indexed.map((item) => item.text),
    correctIndex: indexed.findIndex((item) => item.isCorrect),
    source: 'local',
  };
}

export function getLocalQuestions(
  language: Language,
  amount: number,
  category: TriviaCategory = 'any',
  difficulty: 'easy' | 'medium' | 'hard' | 'any' = 'any',
  broaden = true
): TriviaQuestion[] {
  const bank = language === 'sv' ? SWEDISH_TRIVIA_BANK : ENGLISH_TRIVIA_BANK;

  const filtered = bank.filter((q) => {
    const catOk = category === 'any' || q.category === category;
    const diffOk = difficulty === 'any' || q.difficulty === difficulty;
    return catOk && diffOk;
  });

  if (broaden) {
    // Broaden if not enough exact matches
    if (filtered.length < amount) {
      const byCat = bank.filter((q) => category === 'any' || q.category === category);
      const seen = new Set(filtered.map((q) => q.id));
      for (const q of byCat) {
        if (!seen.has(q.id)) {
          filtered.push(q);
          seen.add(q.id);
        }
      }
    }
    if (filtered.length < amount) {
      const seen = new Set(filtered.map((q) => q.id));
      for (const q of bank) {
        if (!seen.has(q.id)) {
          filtered.push(q);
          seen.add(q.id);
        }
      }
    }
  }

  // Fisher-Yates shuffle
  const shuffled = [...filtered];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled.slice(0, amount).map((q) => shuffleQuestionOptions(q));
}
