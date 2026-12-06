export class QuoteError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'QuoteError';
    this.status = status;
  }
}
