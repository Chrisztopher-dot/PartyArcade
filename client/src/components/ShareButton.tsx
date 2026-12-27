import { Check, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { copyText } from '../utils/clipboard';
import { soundManager } from '../utils/soundManager';

interface ShareButtonProps {
  getText: () => string;
  className?: string;
}

export function ShareButton({ getText, className = '' }: ShareButtonProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyText(getText());
    if (!ok) return;
    soundManager.click();
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 1800);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`btn-ghost text-xs sm:text-sm ${className}`}
      aria-label={t.app.shareResult}
    >
      {copied ? <Check className="h-4 w-4 text-arcade-neon" /> : <Share2 className="h-4 w-4 text-arcade-blue" />}
      {copied ? t.app.shared : t.app.shareResult}
    </button>
  );
}
