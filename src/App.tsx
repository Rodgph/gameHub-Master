import GameHub from './app/GameHub';
import WidgetShell from './app/WidgetShell';
import { isWidgetViewFromSearch } from './app/widgetRuntime';

function App() {
  console.log('[App] URL:', window.location.search);
  console.log('[App] isWidgetView:', isWidgetViewFromSearch(window.location.search));

  if (isWidgetViewFromSearch(window.location.search)) {
    console.log('[App] Renderizando WidgetShell');
    return <WidgetShell />;
  }

  console.log('[App] Renderizando GameHub');
  return <GameHub />;
}

export default App;
