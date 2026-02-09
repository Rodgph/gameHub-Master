import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// Verificar se estamos em modo widget
const urlParams = new URLSearchParams(window.location.search);
const isWidgetView = urlParams.get('view') === 'widget';

// Adicionar atributo ao body se for widget
if (isWidgetView) {
  document.body.setAttribute('data-view', 'widget');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
