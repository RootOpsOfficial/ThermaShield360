import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import 'leaflet/dist/leaflet.css';
import './lib/api.js';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="ThermaShield 360">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
