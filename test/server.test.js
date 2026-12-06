import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { after, describe, it } from 'node:test';
import { loadEnvFile, startServer } from '../server.js';
import { quoteBody } from '../lib/sampleTrip.js';

const previousKey = process.env.XAI_API_KEY;
delete process.env.XAI_API_KEY;

const server = await startServer({ port: 0, host: '127.0.0.1' });
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

after(async () => {
  if (previousKey === undefined) delete process.env.XAI_API_KEY;
  else process.env.XAI_API_KEY = previousKey;
  server.close();
  await once(server, 'close');
});

describe('local server', () => {
  it('serves the page, the fare module, and nothing else from the repo', async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /Quote a ride/);

    const fare = await fetch(`${base}/lib/fare.js`);
    assert.equal(fare.status, 200);
    assert.match(await fare.text(), /export function calculateFare/);

    const hidden = await fetch(`${base}/server.js`);
    assert.equal(hidden.status, 404);
    const env = await fetch(`${base}/.env`);
    assert.equal(env.status, 404);
  });

  it('writes a template quote and rejects a bad request', async () => {
    const ok = await fetch(`${base}/api/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(quoteBody()),
    });
    assert.equal(ok.status, 200);
    const payload = await ok.json();
    assert.equal(payload.source, 'template');
    assert.equal(payload.total, '$115.60');
    assert.match(payload.message, /Jordan Hale/);

    const missing = await fetch(`${base}/api/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(quoteBody({ trip: { dropoff: '' } })),
    });
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error, /Drop-off is required/);

    const method = await fetch(`${base}/api/quote`);
    assert.equal(method.status, 405);
  });

  it('loads a dotenv file without overriding existing variables', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shoreline-env-'));
    const file = path.join(dir, '.env');
    await writeFile(file, '# comment\nSHORELINE_FROM_FILE=from-file\nSHORELINE_KEEP=from-file\n');
    process.env.SHORELINE_KEEP = 'already-set';
    delete process.env.SHORELINE_FROM_FILE;
    loadEnvFile(file);
    assert.equal(process.env.SHORELINE_FROM_FILE, 'from-file');
    assert.equal(process.env.SHORELINE_KEEP, 'already-set');
    delete process.env.SHORELINE_FROM_FILE;
    delete process.env.SHORELINE_KEEP;
  });
});
