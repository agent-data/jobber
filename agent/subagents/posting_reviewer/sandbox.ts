import { defineSandbox } from 'eve/sandbox';
import { workspaceEnvironment } from '../../lib/host';

export const environment = workspaceEnvironment();
export default defineSandbox(() => environment.open());
