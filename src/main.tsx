import React from 'react';
import ReactDOM from 'react-dom/client';
import { initSentry } from './sentry';
import { App } from './App';

// Init Sentry once, before anything traces.
initSentry();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
