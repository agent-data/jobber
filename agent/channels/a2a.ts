import { a2aChannel } from 'eve/channels/a2a';
import { trustedCaller } from '../lib/local-auth';

export default a2aChannel({ auth: trustedCaller });
