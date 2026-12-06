import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateFare, normalizeSettings, normalizeTrip } from './fare.js';
import { QuoteError } from './errors.js';
import { buildGrokMessages, requestGrokQuote, resolveModel, stripModelFence } from './grok.js';
import { sampleTrip } from './sampleTrip.js';

function messages(format = 'sms', tone = 'professional') {
  const trip = normalizeTrip(sampleTrip);
  const settings = normalizeSettings({});
  return buildGrokMessages({
    trip,
    breakdown: calculateFare(trip, settings),
    settings,
    format,
    tone,
  });
}

describe('Grok request', () => {
  it('tells the model the format, the tone, and the authoritative total', () => {
    const sms = messages('sms', 'brief');
    assert.match(sms[0].content, /text message/);
    assert.match(sms[0].content, /Do not include the itemized list/);
    assert.doesNotMatch(sms[0].content, /Subject: "/);
    const email = messages('email', 'warm');
    assert.match(email[0].content, /Subject: /);
    assert.match(email[0].content, /Tone: warm/);
    assert.match(email[1].content, /218 Riverview Lane/);
    assert.match(email[1].content, /Total: \$115\.60/);
    assert.doesNotMatch(JSON.stringify(email), /XAI_API_KEY|Bearer /);
  });

  it('defaults the model and rejects a model id that is not a Grok name', () => {
    const previous = process.env.XAI_MODEL;
    delete process.env.XAI_MODEL;
    try {
      assert.equal(resolveModel(), 'grok-4.7');
      assert.equal(resolveModel('grok-4.5'), 'grok-4.5');
      assert.throws(() => resolveModel('../grok'), QuoteError);
    } finally {
      if (previous === undefined) delete process.env.XAI_MODEL;
      else process.env.XAI_MODEL = previous;
    }
  });

  it('strips a single code fence', () => {
    assert.equal(stripModelFence('```text\nHello\n```'), 'Hello');
    assert.equal(stripModelFence('Hello'), 'Hello');
  });

  it('posts to the xAI chat completions API and returns the message', async () => {
    let seen;
    const fetchImpl = async (url, options) => {
      seen = { url, options };
      return new Response(JSON.stringify({
        choices: [{ message: { content: '```text\nHello Jordan, the total is $115.60.\n```' } }],
      }), { status: 200 });
    };
    const message = await requestGrokQuote({
      messages: messages(),
      apiKey: 'test-key',
      model: 'grok-4.7',
      fetchImpl,
    });
    assert.equal(seen.url, 'https://api.x.ai/v1/chat/completions');
    assert.equal(seen.options.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(seen.options.body);
    assert.equal(body.model, 'grok-4.7');
    assert.equal(body.stream, false);
    assert.equal(message, 'Hello Jordan, the total is $115.60.');
  });

  it('surfaces an API error without echoing the key', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({
      code: 'invalid-argument',
      error: 'Incorrect API key provided',
    }), { status: 401 });
    await assert.rejects(
      () => requestGrokQuote({
        messages: messages(),
        apiKey: 'super-secret-key',
        model: 'grok-4.7',
        fetchImpl,
      }),
      (error) => {
        assert.equal(error.status, 502);
        assert.match(error.message, /Incorrect API key provided/);
        assert.doesNotMatch(error.message, /super-secret-key/);
        return true;
      },
    );
  });

  it('rejects an empty completion and a network failure', async () => {
    await assert.rejects(
      () => requestGrokQuote({
        messages: messages(),
        apiKey: 'test-key',
        model: 'grok-4.7',
        fetchImpl: async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
      }),
      (error) => error instanceof QuoteError && /empty quote/.test(error.message),
    );
    await assert.rejects(
      () => requestGrokQuote({
        messages: messages(),
        apiKey: 'test-key',
        model: 'grok-4.7',
        fetchImpl: async () => {
          throw new Error('socket hang up');
        },
      }),
      (error) => error instanceof QuoteError && error.message === 'Could not reach the xAI API.',
    );
  });
});
