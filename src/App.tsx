import GameHub from './app/GameHub';
import WidgetShell from './app/WidgetShell';
import { isWidgetViewFromSearch } from './app/widgetRuntime';

function App() {
  if (isWidgetViewFromSearch(window.location.search)) {
    return <WidgetShell />;
  }

  return <GameHub />;
}

export default App;
