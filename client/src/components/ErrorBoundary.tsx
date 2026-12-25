import { AlertTriangle, RotateCcw } from 'lucide-react';
import React from 'react';
import { en } from '../i18n/en';
import { sv } from '../i18n/sv';

function getErrorCopy() {
  try {
    const lang = localStorage.getItem('partyarcade:lang');
    return lang === 'sv' ? sv.app : en.app;
  } catch {
    return en.app;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('PartyArcade UI error boundary caught:', error, info);
    if (import.meta.env.VITE_SENTRY_DSN) {
      void import('../utils/sentry').then((m) =>
        m.captureClientException(error, {
          source: 'ErrorBoundary',
          componentStack: info.componentStack,
        })
      );
    }
  }

  render() {
    if (this.state.hasError) {
      const copy = getErrorCopy();
      return (
        <div className="min-h-screen neo-grid-bg flex items-center justify-center p-6">
          <div className="glass-panel max-w-md w-full p-8 text-center space-y-4">
            <AlertTriangle className="mx-auto h-12 w-12 text-arcade-coral" />
            <h1 className="font-display text-2xl font-bold text-white">{copy.errorTitle}</h1>
            <p className="text-sm text-slate-300">{copy.errorDesc}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary mx-auto px-6 py-3"
            >
              <RotateCcw className="h-4 w-4" />
              {copy.reloadApp}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
