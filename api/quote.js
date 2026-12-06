import { QuoteError, clientIp, handleQuote } from '../lib/quoteHandler.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    let body = req.body ?? {};
    if (typeof body === 'string') body = body.trim() ? JSON.parse(body) : {};
    const result = await handleQuote(body, { ip: clientIp(req) });
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'Request body must be JSON.' });
      return;
    }
    const status = error instanceof QuoteError ? error.status : 500;
    const message = error instanceof QuoteError ? error.message : 'Something went wrong.';
    if (!(error instanceof QuoteError) || status >= 500) console.error(error);
    res.status(status).json({ error: message });
  }
}
