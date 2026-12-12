import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initAnalytics } from './client/lib/analytics.ts';
import App from './App.tsx';
import './index.css';
import './manuscript.css';

// Amplitude no-ops when VITE_AMPLITUDE_API_KEY is unset (local / tests).
initAnalytics();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
