import type { ModuleView } from '@openv/ui-kit';
import { ControlPlane } from './panel/ControlPlane.tsx';

/** Compiled into openv-ui's page (resource.config.ts `views: true`). */
export const views: Record<string, ModuleView<never>> = {
  'controlPlane:panel': ControlPlane as ModuleView<never>,
};
