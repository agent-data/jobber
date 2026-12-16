import assert from 'node:assert/strict';
import test from 'node:test';

const endpoint = new URL(process.env.JOBBER_LINQ_CHECK_URL ?? 'http://127.0.0.1:0/eve/v1/linq');
if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || !endpoint.port || endpoint.port === '0'
    || endpoint.pathname !== '/eve/v1/linq') throw new Error('Set JOBBER_LINQ_CHECK_URL to the isolated loopback Linq endpoint.');

test('the native Linq endpoint rejects unsigned local input before conversation admission', async () => {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'text/plain' },
    body: 'This local verification check has no webhook signature.',
  });
  assert.equal(response.status, 401);
  assert.equal(await response.text(), 'Invalid Linq webhook');
});
