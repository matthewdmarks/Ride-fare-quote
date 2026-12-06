import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateFare, normalizeSettings, normalizeTrip } from './fare.js';
import { buildTemplateQuote, buildTripSheet, formatWhen } from './quoteTemplate.js';
import { sampleTrip } from './sampleTrip.js';

function quote(tone, format = 'sms', tripOverrides = {}, settingOverrides = {}) {
  const trip = normalizeTrip({ ...sampleTrip, ...tripOverrides });
  const settings = normalizeSettings(settingOverrides);
  const breakdown = calculateFare(trip, settings);
  return buildTemplateQuote({ trip, breakdown, settings, format, tone });
}

const professionalSms = `Hello Jordan Hale,

Shoreline Private Car quote
Tuesday, December 8, 2026 at 3:30 PM

Pickup: 218 Riverview Lane, North Venice, FL
Drop-off: Sarasota-Bradenton International (SRQ)
Sedan · 2 passengers · 24 miles · about 38 minutes
1 extra stop · 10 minutes of wait time

Base fare: $15.00
Distance (24 mi × $2.75): $66.00
Time (38 min × $0.45): $17.10
Extra stops (1 × $10.00): $10.00
Wait time (10 min × $0.75): $7.50

Total: $115.60

This is the full fare from our rate card. Reply if you would like to book.

Shoreline Private Car
Sarasota & North Venice`;

describe('quote template', () => {
  it('formats the pickup clock without using the server time zone', () => {
    assert.equal(formatWhen('2026-12-08T15:30').long, 'Tuesday, December 8, 2026 at 3:30 PM');
    assert.equal(formatWhen('2026-12-08T15:30').short, 'Tue, Dec 8, 3:30 PM');
    assert.equal(formatWhen('2026-12-08T00:05').long, 'Tuesday, December 8, 2026 at 12:05 AM');
  });

  it('writes the sample professional text message', () => {
    assert.equal(quote('professional'), professionalSms);
  });

  it('puts a subject line on emails and keeps it off text messages', () => {
    const email = quote('professional', 'email');
    assert.match(email, /^Subject: Ride quote · Tue, Dec 8, 3:30 PM · \$115\.60\n\nHello Jordan Hale,/);
    assert.doesNotMatch(quote('warm'), /^Subject:/);
    assert.doesNotMatch(quote('brief'), /^Subject:/);
  });

  it('changes the wording with the tone and stays shorter when brief', () => {
    const warm = quote('warm');
    const brief = quote('brief');
    const professional = quote('professional');
    assert.match(warm, /^Hi Jordan Hale,/);
    assert.match(warm, /glad to drive you/);
    assert.match(warm, /Base fare: \$15\.00/);
    assert.match(brief, /Reply YES to book\./);
    assert.doesNotMatch(brief, /Base fare/);
    assert.ok(brief.length < professional.length);
    assert.ok(brief.length < warm.length);
  });

  it('mentions round trip, airport, late night, capacity, and a phone', () => {
    const message = quote('professional', 'sms', {
      roundTrip: true,
      airportPickup: true,
      pickupAt: '2026-12-08T22:10',
      passengers: 5,
      vehicleType: 'sedan',
    }, { companyPhone: '(941) 555-0148' });
    assert.match(message, /each way/);
    assert.match(message, /airport pickup/);
    assert.match(message, /late-night rate/);
    assert.match(message, /usually seats 3/);
    assert.match(message, /Return trip/);
    assert.match(message, /Round-trip discount \(10%\): -\$/);
    assert.match(message, /\(941\) 555-0148/);
  });

  it('greets a customer with no name and builds a trip sheet for Grok', () => {
    const message = quote('professional', 'sms', { customerName: '' });
    assert.match(message, /^Hello,/);
    const trip = normalizeTrip(sampleTrip);
    const settings = normalizeSettings({});
    const sheet = buildTripSheet({
      trip,
      breakdown: calculateFare(trip, settings),
      settings,
      format: 'sms',
      tone: 'brief',
    });
    assert.match(sheet, /Pickup: 218 Riverview Lane/);
    assert.match(sheet, /Total: \$115\.60/);
    assert.match(sheet, /Phone: \(none\)/);
    assert.match(sheet, /do not change any amount/);
  });
});
