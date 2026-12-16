import { defineAgent } from 'eve';
import { modelConfiguration } from './lib/models';

// Shared saved choices are resolved by Eve for each native turn.
export default defineAgent({
  ...modelConfiguration('main'),
});
