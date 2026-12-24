import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Dynamically load optional Sentry reporter only when a public DSN is configured
if (import.meta.env.VITE_SENTRY_DSN) {
  void import('./utils/sentry').then((m) => m.initClientSentry());
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
