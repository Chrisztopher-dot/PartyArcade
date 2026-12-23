import { Check, Share2 } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { soundManager } from '../utils/soundManager';

interface ShareButtonProps {
  getText: () => string;
  className?: string;
}

export function ShareButton({ getText, className = '' }: ShareButtonProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = getText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    soundManager.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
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
