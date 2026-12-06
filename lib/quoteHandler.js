import { assertQuotable, calculateFare, formatUsd, FareError, normalizeSettings, normalizeTrip } from './fare.js';
import { QuoteError } from './errors.js';
import { buildGrokMessages, requestGrokQuote, resolveModel } from './grok.js';
import { buildTemplateQuote } from './quoteTemplate.js';
import { allowRequest } from './rateLimit.js';

export { QuoteError } from './errors.js';

export function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const hop = forwarded.split(',')[0].trim();
    if (hop) return hop.slice(0, 80);
  }
  return req.socket?.remoteAddress || 'local';
}

export async function handleQuote(body, { ip = 'local', fetchImpl, apiKey, model } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new QuoteError('Request body must be a JSON object.', 400);
  }
  if (body.format !== 'sms' && body.format !== 'email') {
    throw new QuoteError('Format must be sms or email.', 400);
  }
  if (!['professional', 'warm', 'brief'].includes(body.tone)) {
    throw new QuoteError('Tone must be professional, warm, or brief.', 400);
  }

  let trip;
  let settings;
  let breakdown;
  try {
    settings = normalizeSettings(body.settings || {});
    trip = normalizeTrip(body.trip || {});
    assertQuotable(trip);
    breakdown = calculateFare(trip, settings);
  } catch (error) {
    if (error instanceof FareError) throw new QuoteError(error.message, 400);
    throw error;
  }

  const input = { trip, breakdown, settings, format: body.format, tone: body.tone };
  const template = buildTemplateQuote(input);
  const key = String(apiKey ?? process.env.XAI_API_KEY ?? '').trim();
  const total = formatUsd(breakdown.totalCents);

  if (!key) {
    return { message: template, source: 'template', model: null, total, totalCents: breakdown.totalCents };
  }

  if (!allowRequest(ip)) {
    throw new QuoteError('Too many Grok requests. Wait a minute and try again.', 429);
  }

  const resolvedModel = resolveModel(model);
  const message = await requestGrokQuote({
    messages: buildGrokMessages(input),
    apiKey: key,
    model: resolvedModel,
    fetchImpl,
  });

  return {
    message,
    source: 'grok',
    model: resolvedModel,
    total,
    totalCents: breakdown.totalCents,
  };
}
