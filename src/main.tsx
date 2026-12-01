import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/manrope';
import '@fontsource-variable/fraunces/wght.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import './index.css';
import App from './App';
import { instalarCapturaErrores } from './lib/errores';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);

instalarCapturaErrores();

// PWA: solo en producción, para no interferir con el HMR de desarrollo.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const teniaControl = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (teniaControl) window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registro) => {
        // Comprueba si hay una versión nueva al abrir; si la hay, el
        // controllerchange recarga una sola vez.
        void registro.update();
      })
      .catch((e) => {
        console.warn('Sin service worker:', e);
      });
  });
}
