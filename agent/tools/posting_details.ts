import { defineTool } from 'eve/tools';
import { detailInput, prepareDetails } from '../lib/postings';

export default defineTool({
  description: 'Inspect one saved posting and its source details without a fit assessment. Reuse saved details unless refresh is true. Otherwise use the posting’s detail request when available. Missing details and request errors remain separate from fit. The review tools use this same preparation.',
  inputSchema: detailInput,
  execute: prepareDetails,
});
