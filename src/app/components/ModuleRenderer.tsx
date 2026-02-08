import type { ModuleMode } from '../domain/moduleTypes';
import type { ModuleInstance } from '../domain/workspace';
import { moduleComponents } from '../../modules';

interface ModuleRendererProps {
  instance: ModuleInstance;
  mode: ModuleMode;
  onConfigChange: (patch: Record<string, unknown>) => void;
}

function UnknownModule() {
  return <div>Modulo nao registrado.</div>;
}

export default function ModuleRenderer({ instance, mode, onConfigChange }: ModuleRendererProps) {
  const Component = moduleComponents[instance.type] ?? UnknownModule;

  return (
    <Component
      instance={instance}
      mode={mode}
      onConfigChange={onConfigChange}
    />
  );
}
