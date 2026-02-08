import type { ModuleMode } from '../app/domain/moduleTypes';
import type { ModuleInstance } from '../app/domain/workspace';

export interface ModuleComponentProps {
  instance: ModuleInstance;
  mode: ModuleMode;
  onConfigChange: (patch: Record<string, unknown>) => void;
}
