/**
 * @module main
 * Browser entry point: loads the stylesheet and renders <App /> into `#app`.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import { App } from './App';
import { createDemoFromQuery } from './device/create-demo';
import './styles.css';

const root = document.getElementById('app');
if (root) {
  const setup = createDemoFromQuery(window.location.search, (input, init) => fetch(input, init));
  createRoot(root).render(
    <StrictMode>
      <App setup={setup} />
    </StrictMode>,
  );
}
