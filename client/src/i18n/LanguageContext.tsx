import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Language } from '../types';
import { unlockAchievement } from '../utils/achievements';
import { en, type TranslationDict } from './en';
import { sv } from './sv';

const LANG_KEY = 'partyarcade:lang';
const DICTS: Record<Language, TranslationDict> = { sv, en };

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationDict;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function detectInitialLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'sv' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(detectInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback(
    (lang: Language) => {
      if (lang !== language) {
        unlockAchievement('polyglot');
      }
      setLanguageState(lang);
      try {
        localStorage.setItem(LANG_KEY, lang);
      } catch {
        // ignore storage errors
      }
    },
    [language]
  );

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t: DICTS[language] }}>
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function getTranslation(lang: Language): TranslationDict {
  return DICTS[lang];
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useI18n must be used within LanguageProvider');
  return ctx;
}
