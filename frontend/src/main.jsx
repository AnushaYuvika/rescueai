import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

// Fonts are bundled and served from our own origin: no third-party font requests.
import '@fontsource-variable/geist';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/noto-sans-devanagari';
import '@fontsource-variable/noto-sans-tamil';

import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/app.css';
import './styles/pages.css';
import './styles/studio.css';
import './styles/chat.css';
import './styles/landing.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
