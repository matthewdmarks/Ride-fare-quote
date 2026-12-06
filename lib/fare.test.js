import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SETTINGS,
  FareError,
  calculateFare,
  formatUsd,
  isLateNightHour,
  normalizeSettings,
  normalizeTrip,
} from './fare.js';
import { sampleTrip } from './sampleTrip.js';

function sumCents(lines) {
  return lines.reduce((sum, item) => sum + item.cents, 0);
}

describe('formatUsd', () => {
  it('formats cents with a sign and thousands separators', () => {
    assert.equal(formatUsd(11560), '$115.60');
    assert.equal(formatUsd(0), '$0.00');
    assert.equal(formatUsd(-2312), '-$23.12');
    assert.equal(formatUsd(123456), '$1,234.56');
  });
});

describe('late-night window', () => {
  it('wraps past midnight and excludes the end hour', () => {
    assert.equal(isLateNightHour(21, 22, 6), false);
    assert.equal(isLateNightHour(22, 22, 6), true);
    assert.equal(isLateNightHour(23, 22, 6), true);
    assert.equal(isLateNightHour(0, 22, 6), true);
    assert.equal(isLateNightHour(5, 22, 6), true);
    assert.equal(isLateNightHour(6, 22, 6), false);
  });

  it('supports a window that does not cross midnight', () => {
    assert.equal(isLateNightHour(9, 9, 11), true);
    assert.equal(isLateNightHour(10, 9, 11), true);
    assert.equal(isLateNightHour(11, 9, 11), false);
    assert.equal(isLateNightHour(22, 9, 11), false);
  });

  it('turns the surcharge off when the hours match', () => {
    assert.equal(isLateNightHour(23, 0, 0), false);
    assert.equal(isLateNightHour(null, 22, 6), false);
  });
});

describe('calculateFare', () => {
  it('prices the README sample trip at $115.60', () => {
    const fare = calculateFare(sampleTrip);
    assert.equal(fare.totalCents, 11560);
    assert.equal(formatUsd(fare.totalCents), '$115.60');
    assert.equal(sumCents(fare.lines), fare.totalCents);
    assert.deepEqual(
      fare.lines.map((item) => [item.id, item.cents]),
      [
        ['base', 1500],
        ['distance', 6600],
        ['time', 1710],
        ['stops', 1000],
        ['wait', 750],
      ],
    );
    assert.equal(fare.lines[1].detail, '24 mi × $2.75');
    assert.equal(fare.flags.lateNight, false);
    assert.equal(fare.flags.minimumApplied, false);
  });

  it('adds the SUV supplement on the metered fare only', () => {
    const fare = calculateFare({ ...sampleTrip, vehicleType: 'suv' });
    assert.equal(fare.totalCents, 14013);
    const suv = fare.lines.find((item) => item.id === 'suv');
    assert.equal(suv.cents, 2453);
    assert.match(suv.detail, /× 1\.25/);
    assert.equal(sumCents(fare.lines), fare.totalCents);
  });

  it('applies a 20% late-night surcharge before the minimum', () => {
    const fare = calculateFare({ ...sampleTrip, pickupAt: '2026-12-08T23:15' });
    assert.equal(fare.flags.lateNight, true);
    assert.equal(fare.lines.find((item) => item.id === 'lateNight').cents, 2312);
    assert.equal(fare.totalCents, 13872);
  });

  it('does not treat 6:00 AM as late when the window ends at 6', () => {
    const fare = calculateFare({ ...sampleTrip, pickupAt: '2026-12-08T06:00' });
    assert.equal(fare.flags.lateNight, false);
    assert.equal(fare.totalCents, 11560);
  });

  it('raises a short trip to the minimum after the late-night surcharge', () => {
    const daytime = calculateFare({ ...sampleTrip, miles: 1, minutes: 5, extraStops: 0, waitMinutes: 0 });
    assert.equal(daytime.lines.find((item) => item.id === 'minimum').cents, 2500);
    assert.equal(daytime.totalCents, 4500);

    const late = calculateFare({
      ...sampleTrip,
      miles: 1,
      minutes: 5,
      extraStops: 0,
      waitMinutes: 0,
      pickupAt: '2026-12-08T23:00',
    });
    assert.equal(late.lines.find((item) => item.id === 'lateNight').cents, 400);
    assert.equal(late.lines.find((item) => item.id === 'minimum').cents, 2100);
    assert.equal(late.totalCents, 4500);
  });

  it('doubles the one-way total and then takes the round-trip discount', () => {
    const fare = calculateFare({ ...sampleTrip, roundTrip: true });
    assert.equal(fare.lines.find((item) => item.id === 'return').cents, 11560);
    assert.equal(fare.lines.find((item) => item.id === 'roundTripDiscount').cents, -2312);
    assert.equal(fare.totalCents, 20808);
    assert.equal(sumCents(fare.lines), fare.totalCents);
  });

  it('lets the round-trip discount land below twice the minimum', () => {
    const fare = calculateFare({
      ...sampleTrip,
      miles: 1,
      minutes: 5,
      extraStops: 0,
      waitMinutes: 0,
      roundTrip: true,
    });
    assert.equal(fare.oneWayCents, 4500);
    assert.equal(fare.totalCents, 8100);
  });

  it('omits a zero round-trip discount and a zero SUV supplement', () => {
    const round = calculateFare({ ...sampleTrip, roundTrip: true }, {
      ...DEFAULT_SETTINGS,
      roundTripDiscountPercent: 0,
    });
    assert.equal(round.totalCents, 23120);
    assert.equal(round.lines.some((item) => item.id === 'roundTripDiscount'), false);

    const suv = calculateFare({ ...sampleTrip, vehicleType: 'suv' }, {
      ...DEFAULT_SETTINGS,
      suvMultiplier: 1,
    });
    assert.equal(suv.lines.some((item) => item.id === 'suv'), false);
    assert.equal(suv.totalCents, calculateFare(sampleTrip).totalCents);
  });

  it('rounds a half cent of distance away from zero', () => {
    const fare = calculateFare({ ...sampleTrip, miles: 0.5, minutes: 0, extraStops: 0, waitMinutes: 0 });
    assert.equal(fare.lines.find((item) => item.id === 'distance').cents, 138);
  });

  it('keeps the lines in agreement on a trip that uses every adjustment', () => {
    const fare = calculateFare({
      ...sampleTrip,
      miles: 0,
      minutes: 0,
      vehicleType: 'suv',
      extraStops: 0,
      waitMinutes: 0,
      airportPickup: false,
      roundTrip: true,
      pickupAt: '2026-12-08T23:40',
      passengers: 7,
    });
    assert.equal(fare.flags.overCapacity, true);
    assert.equal(fare.flags.minimumApplied, true);
    assert.equal(fare.flags.lateNight, true);
    assert.equal(sumCents(fare.lines), fare.totalCents);
    assert.equal(fare.totalCents, 8100);
  });

  it('accepts numeric strings and ignores an unscheduled pickup', () => {
    const fare = calculateFare({ ...sampleTrip, miles: '24', minutes: '38', pickupAt: '' });
    assert.equal(fare.totalCents, 11560);
    assert.equal(fare.flags.lateNight, false);
  });

  it('rejects miles, dates, vehicles, and rate-card values outside the bounds', () => {
    assert.throws(() => calculateFare({ ...sampleTrip, miles: -1 }), FareError);
    assert.throws(() => calculateFare({ ...sampleTrip, extraStops: 1.5 }), FareError);
    assert.throws(() => calculateFare({ ...sampleTrip, passengers: 0 }), FareError);
    assert.throws(() => calculateFare({ ...sampleTrip, vehicleType: 'van' }), FareError);
    assert.throws(() => calculateFare({ ...sampleTrip, pickupAt: '2026-02-31T10:00' }), FareError);
    assert.throws(() => normalizeSettings({ ...DEFAULT_SETTINGS, suvMultiplier: 0.5 }), FareError);
    assert.throws(() => normalizeSettings({ lateNightStartHour: 24 }), FareError);
    assert.throws(() => normalizeSettings({ roundTripDiscountPercent: 101 }), FareError);
    assert.throws(() => normalizeSettings({ companyPhone: 'call me' }), FareError);
  });

  it('fills a partial rate card from the defaults', () => {
    const settings = normalizeSettings({ baseFare: 20, companyName: '   ' });
    assert.equal(settings.baseFare, 20);
    assert.equal(settings.perMile, DEFAULT_SETTINGS.perMile);
    assert.equal(settings.companyName, DEFAULT_SETTINGS.companyName);
  });

  it('normalizes a trip without keeping the raw input object', () => {
    const input = { ...sampleTrip };
    const trip = normalizeTrip(input);
    trip.miles = 1;
    assert.equal(input.miles, 24);
    assert.equal(trip.hour, 15);
  });
});
