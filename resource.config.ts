import { defineResource } from '@openv/tooling';

export default defineResource({
  description: 'The Control Plane: staff panel over config records and the kernel operator tools',
  version: '0.1.0',
  dependencies: ['openv-core', 'openv-ui'],
  views: true,
});
