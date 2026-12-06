import { QuoteError } from './errors.js';
import { buildTripSheet } from './quoteTemplate.js';

const TONE_RULES = {
  professional: 'Tone: professional. Courteous and direct. Include every itemized amount from the trip sheet.',
  warm: 'Tone: warm. Friendly and calm, like a person at a small car service. Include every itemized amount from the trip sheet.',
  brief: 'Tone: brief. The shortest message that still has the pickup, drop-off, time, vehicle, passengers, and total. Do not include the itemized list.',
};

export function buildGrokMessages(input) {
  const formatRule = input.format === 'email'
    ? 'Write an email. The first line must be "Subject: " followed by a short subject. Then a blank line, then the body. Do not use markdown.'
    : 'Write a text message. Plain text only. No subject line. No markdown. Keep it under 900 characters.';

  return [
    {
      role: 'system',
      content: [
        'You write customer-facing ride quotes for a small private car service in Sarasota and North Venice, Florida.',
        'Use only the facts and dollar amounts in the trip sheet. Do not invent fees, discounts, taxes, tips, policies, flight numbers, or times.',
        'The total is final. Do not recompute it and do not round it differently.',
        'If the phone is "(none)", do not invent a phone number.',
        'No emoji, hashtags, or markdown.',
        formatRule,
        TONE_RULES[input.tone],
        'End with the company name.',
      ].join('\n'),
    },
    { role: 'user', content: buildTripSheet(input) },
  ];
}

export function resolveModel(explicit) {
  const model = String(explicit ?? process.env.XAI_MODEL ?? '').trim() || 'grok-4.7';
  if (!/^grok-[A-Za-z0-9._-]{1,64}$/.test(model)) {
    throw new QuoteError('XAI_MODEL must look like grok-4.7.', 500);
  }
  return model;
}

export function stripModelFence(text) {
  const trimmed = String(text ?? '').trim();
  const fenced = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(trimmed);
  return (fenced ? fenced[1] : trimmed).trim();
}

export async function requestGrokQuote({
  messages,
  apiKey,
  model,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  let response;
  try {
    response = await fetchImpl('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages, stream: false }),
      signal: signal ?? AbortSignal.timeout(25_000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new QuoteError('The Grok request timed out. Try again.', 502);
    }
    throw new QuoteError('Could not reach the xAI API.', 502);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail = data?.error?.message || data?.error || data?.message;
    const message = typeof detail === 'string' && detail.length > 0 && detail.length < 300
      ? `Grok could not write the quote: ${detail}`
      : `Grok could not write the quote (HTTP ${response.status}).`;
    throw new QuoteError(message, 502);
  }

  const message = stripModelFence(data?.choices?.[0]?.message?.content);
  if (!message) throw new QuoteError('Grok returned an empty quote.', 502);
  return message;
}
