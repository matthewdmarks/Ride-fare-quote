import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { handleQuote } from './quoteHandler.js';
import { QuoteError } from './errors.js';
import { resetRateLimit } from './rateLimit.js';
import { quoteBody } from './sampleTrip.js';

const ORIGINAL_KEY = process.env.XAI_API_KEY;
const ORIGINAL_MODEL = process.env.XAI_MODEL;

afterEach(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.XAI_API_KEY;
  else process.env.XAI_API_KEY = ORIGINAL_KEY;
  if (ORIGINAL_MODEL === undefined) delete process.env.XAI_MODEL;
  else process.env.XAI_MODEL = ORIGINAL_MODEL;
  resetRateLimit();
});

describe('handleQuote', { concurrency: false }, () => {
  it('uses the built-in template when no key is set', async () => {
    delete process.env.XAI_API_KEY;
    const result = await handleQuote(quoteBody());
    assert.equal(result.source, 'template');
    assert.equal(result.model, null);
    assert.equal(result.total, '$115.60');
    assert.match(result.message, /Hello Jordan Hale/);
    assert.match(result.message, /Total: \$115\.60/);
  });

  it('treats a blank key as no key', async () => {
    process.env.XAI_API_KEY = '   ';
    const result = await handleQuote(quoteBody(), { apiKey: '  ' });
    assert.equal(result.source, 'template');
  });

  it('calls Grok when a key is present and labels the model', async () => {
    let seenUrl = '';
    const fetchImpl = async (url, options) => {
      seenUrl = url;
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'grok-4.5');
      assert.equal(options.headers.Authorization, 'Bearer live-key');
      assert.match(body.messages[1].content, /\$115\.60/);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'Quote from Grok. Total $115.60.' } }],
      }), { status: 200 });
    };
    const result = await handleQuote(quoteBody(), {
      apiKey: 'live-key',
      model: 'grok-4.5',
      fetchImpl,
      ip: '203.0.113.10',
    });
    assert.equal(seenUrl, 'https://api.x.ai/v1/chat/completions');
    assert.equal(result.source, 'grok');
    assert.equal(result.model, 'grok-4.5');
    assert.equal(result.message, 'Quote from Grok. Total $115.60.');
    assert.equal(result.totalCents, 11560);
  });

  it('rejects a trip that cannot be quoted', async () => {
    await assert.rejects(
      () => handleQuote(quoteBody({ trip: { pickup: '' } })),
      (error) => error instanceof QuoteError && error.status === 400 && /Pickup is required/.test(error.message),
    );
    await assert.rejects(
      () => handleQuote(quoteBody({ format: 'postcard' })),
      (error) => error instanceof QuoteError && error.status === 400,
    );
    await assert.rejects(
      () => handleQuote(quoteBody({ tone: 'silly' })),
      (error) => error instanceof QuoteError && error.status === 400,
    );
  });

  it('limits repeated Grok calls from one address and does not limit the template', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'OK' } }],
    }), { status: 200 });
    for (let i = 0; i < 20; i += 1) {
      const result = await handleQuote(quoteBody(), { apiKey: 'live-key', fetchImpl, ip: '198.51.100.4' });
      assert.equal(result.source, 'grok');
    }
    await assert.rejects(
      () => handleQuote(quoteBody(), { apiKey: 'live-key', fetchImpl, ip: '198.51.100.4' }),
      (error) => error instanceof QuoteError && error.status === 429,
    );
    for (let i = 0; i < 25; i += 1) {
      const result = await handleQuote(quoteBody(), { apiKey: '', ip: '198.51.100.4' });
      assert.equal(result.source, 'template');
    }
  });
});
