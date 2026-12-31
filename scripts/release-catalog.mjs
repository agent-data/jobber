// Release preparation only. Public Models.dev v1 cost is already USD / million.
// https://github.com/anomalyco/models.dev/blob/d5fffc2d983f0f0b5af2fde90d62cf9e5fc67bed/README.md
import { hash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { connections } from '../models/connections.mjs';

const source = 'https://models.dev/api.json';
const response = await fetch(source, { signal: AbortSignal.timeout(30000), redirect: 'error' });
if (!response.ok) throw new Error('Models.dev returned HTTP ' + response.status);
const content = await response.text();
const catalog = JSON.parse(content);
const text = z.string().trim().min(1).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const rate = z.number().nonnegative().optional();
const row = z.object({
  id: text, name: text, type: text.optional(), modalities: z.object({ output: z.array(text) }).optional(),
  tool_call: z.boolean().optional(), structured_output: z.boolean().optional(),
  limit: z.object({ output: rate }).optional(),
  cost: z.object({ input: rate, output: rate }).optional(),
});
// Embeddings, transcriptions and rankings may advertise text output.
// Only known service types rule out ordinary language generation.
const otherTypes = new Set(['embedding', 'reranking', 'transcription', 'image', 'video', 'speech', 'realtime']);
const providers = {};
for (const { snapshot: provider } of Object.values(connections)) {
  if (!provider || providers[provider]) continue;
  const records = catalog[provider]?.models;
  if (!records) throw new Error('Missing Models.dev provider ' + provider);
  providers[provider] = z.array(row).nonempty().parse(Object.values(records)).map(item => ({
    id: item.id, name: item.name, text: otherTypes.has(item.type) ? false : item.modalities?.output.includes('text'),
    tools: item.tool_call, structured: item.structured_output, maxOutput: item.limit?.output,
    input: item.cost?.input, output: item.cost?.output,
  })).sort((a, b) => a.id.localeCompare(b.id));
}
const snapshot = { source, sha256: hash('sha256', content), observedAt: new Date().toISOString(), providers };
writeFileSync(new URL('../models/public-catalog.json', import.meta.url), JSON.stringify(snapshot) + '\n');
console.log(snapshot.observedAt, snapshot.sha256);
