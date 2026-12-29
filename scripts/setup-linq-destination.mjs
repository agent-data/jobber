import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { home } from './settings.mjs';
import { databaseOperation } from './postgres.mjs';
import { linqUpdateConnections } from '../notifications/destination.mjs';
import { bindLinqSetup } from './linq-enrollment.mjs';
import { schedulerDatabaseUri } from '../scheduling/runtime.mjs';

// Trusted local setup only: this is not an agent capability accepting arbitrary recipients.
// Read the selected runtime's built authority; requested/pending configuration grants no access.
const { values } = parseArgs({ options: { proof: { type: 'string' } } });
if (!values.proof) throw new Error('--proof must name the private verified Linq enrollment evidence. See notifications/DESTINATIONS.md.');
const runtime = JSON.parse(readFileSync(join(home, 'runtime.json'), 'utf8'));
if (runtime.state !== 'ready' || !runtime.notifications?.linq || !runtime.postgres?.configuration)
  throw new Error('The selected runtime must be ready with built Linq enrollment and notification binding support. No services were started.');
if (!linqUpdateConnections(runtime.notifications).some(item => item.id === 'linq'))
  throw new Error('Linq updates are off for this connection. Review the line in setup before importing a destination.');
const proof = JSON.parse(readFileSync(resolve(values.proof), 'utf8'));
const { uri } = databaseOperation(runtime.postgres.configuration, 'connection');
const destinationRef = await bindLinqSetup(schedulerDatabaseUri(uri), proof, runtime.notifications);
console.log(JSON.stringify({ destination_ref: destinationRef, provenance: 'verified_setup', delivery: 'not_attempted' }));
