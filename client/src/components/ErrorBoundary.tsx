import { AlertTriangle, RotateCcw } from 'lucide-react';
import React from 'react';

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
      return (
        <div className="min-h-screen neo-grid-bg flex items-center justify-center p-6">
          <div className="glass-panel max-w-md w-full p-8 text-center space-y-4">
            <AlertTriangle className="mx-auto h-12 w-12 text-arcade-coral" />
            <h1 className="font-display text-2xl font-bold text-white">Oops! Something went wrong</h1>
            <p className="text-sm text-slate-300">
              A temporary UI error occurred. Reload to jump back into PartyArcade.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary mx-auto px-6 py-3"
            >
              <RotateCcw className="h-4 w-4" />
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
