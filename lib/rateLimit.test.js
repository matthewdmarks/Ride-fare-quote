import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allowRequest, resetRateLimit } from './rateLimit.js';

describe('allowRequest', () => {
  it('allows a burst and then pauses until the window moves', () => {
    resetRateLimit();
    const now = 1_000_000;
    assert.equal(allowRequest('10.0.0.1', { limit: 2, windowMs: 1000, now }), true);
    assert.equal(allowRequest('10.0.0.1', { limit: 2, windowMs: 1000, now: now + 10 }), true);
    assert.equal(allowRequest('10.0.0.1', { limit: 2, windowMs: 1000, now: now + 20 }), false);
    assert.equal(allowRequest('10.0.0.2', { limit: 2, windowMs: 1000, now: now + 20 }), true);
    assert.equal(allowRequest('10.0.0.1', { limit: 2, windowMs: 1000, now: now + 1001 }), true);
    resetRateLimit();
  });
});
