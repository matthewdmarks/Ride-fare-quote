/**
 * Fare math for Shoreline Private Car.
 *
 * One-way total, in cents:
 *   metered = base + miles × per-mile + minutes × per-minute
 *   SUV supplement = round(metered × (SUV multiplier − 1)) when the vehicle is an SUV
 *   extras = airport fee + stops × per-stop + wait minutes × wait rate
 *   late-night = round((metered + SUV + extras) × percent / 100) when the pickup
 *     hour falls in the configured window
 *   one-way = metered + SUV + extras + late-night
 *   if one-way is under the minimum, raise it to the minimum
 *
 * A round trip doubles that one-way total, then subtracts
 * round(doubled × discount percent / 100).
 *
 * The window includes the start hour and excludes the end hour. When the
 * start hour is greater than the end hour, the window crosses midnight
 * (22 and 6 means 10:00 PM until 6:00 AM). Equal hours turn the surcharge off.
 *
 * Every displayed line is an integer number of cents, and the lines sum to the total.
 */

export class FareError extends Error {
  constructor(message, { incomplete = false } = {}) {
    super(message);
    this.name = 'FareError';
    this.incomplete = incomplete;
  }
}

export const DEFAULT_SETTINGS = {
  companyName: 'Shoreline Private Car',
  companyPhone: '',
  baseFare: 15,
  perMile: 2.75,
  perMinute: 0.45,
  minimumFare: 45,
  airportFee: 15,
  perStopFee: 10,
  waitPerMinute: 0.75,
  lateNightSurchargePercent: 20,
  lateNightStartHour: 22,
  lateNightEndHour: 6,
  suvMultiplier: 1.25,
  roundTripDiscountPercent: 10,
};

export const VEHICLE_CAPACITY = { sedan: 3, suv: 6 };

const MONEY_LIMITS = {
  baseFare: ['Base fare', 0, 500],
  perMile: ['Per-mile rate', 0, 50],
  perMinute: ['Per-minute rate', 0, 20],
  minimumFare: ['Minimum fare', 0, 2000],
  airportFee: ['Airport fee', 0, 200],
  perStopFee: ['Per-stop fee', 0, 100],
  waitPerMinute: ['Wait rate', 0, 20],
};

const DECIMAL_LIMITS = {
  lateNightSurchargePercent: ['Late-night surcharge', 0, 100],
  roundTripDiscountPercent: ['Round-trip discount', 0, 100],
  suvMultiplier: ['SUV multiplier', 1, 3],
};

function roundTo(value, places) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function cents(amount) {
  return Math.round(amount * 100);
}

export function formatUsd(amountCents) {
  const sign = amountCents < 0 ? '-' : '';
  const absolute = Math.abs(amountCents);
  const dollars = Math.floor(absolute / 100);
  const remainder = String(absolute % 100).padStart(2, '0');
  const withCommas = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${withCommas}.${remainder}`;
}

export function formatQuantity(value) {
  const rounded = Math.round(value * 100) / 100;
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
}

export function isLateNightHour(hour, start, end) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return false;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false;
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

function readText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function readNumber(value, name, min, max, { integer = false, decimals = 2, required = true, fallback } = {}) {
  if (value == null || String(value).trim() === '') {
    if (!required) return fallback;
    throw new FareError(`${name} is required.`, { incomplete: true });
  }
  const numeric = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(numeric)) throw new FareError(`${name} must be a number.`);
  if (integer && !Number.isInteger(numeric)) {
    throw new FareError(`${name} must be a whole number.`);
  }
  const rounded = integer ? numeric : roundTo(numeric, decimals);
  if (rounded < min || rounded > max) {
    throw new FareError(`${name} must be between ${min} and ${max}.`);
  }
  return rounded;
}

function readBool(value) {
  return value === true || value === 'true' || value === 1 || value === '1' || value === 'on';
}

function readPhone(value) {
  const phone = readText(value, 40);
  if (!phone) return '';
  if (!/^[0-9+().\-\s]{7,40}$/.test(phone)) {
    throw new FareError('Phone must be 7 to 40 digits, spaces, or + ( ) . - characters.');
  }
  return phone;
}

function readPickup(value) {
  if (value == null || String(value).trim() === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(String(value).trim());
  if (!match) throw new FareError('Pickup date and time is invalid.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (year < 2020 || year > 2100) {
    throw new FareError('Pickup year must be between 2020 and 2100.');
  }
  if (month < 1 || month > 12 || hour > 23 || minute > 59) {
    throw new FareError('Pickup date and time is invalid.');
  }
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new FareError('Pickup date is invalid.');
  }
  return {
    iso: `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`,
    hour,
  };
}

export function normalizeSettings(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new FareError('Rate card must be an object.');
  }
  const settings = { ...DEFAULT_SETTINGS };
  const company = readText(input.companyName, 80);
  settings.companyName = company || DEFAULT_SETTINGS.companyName;
  settings.companyPhone = readPhone(input.companyPhone);

  for (const [key, [label, min, max]] of Object.entries(MONEY_LIMITS)) {
    settings[key] = readNumber(input[key] ?? settings[key], label, min, max);
  }
  for (const [key, [label, min, max]] of Object.entries(DECIMAL_LIMITS)) {
    settings[key] = readNumber(input[key] ?? settings[key], label, min, max);
  }
  settings.lateNightStartHour = readNumber(
    input.lateNightStartHour ?? settings.lateNightStartHour,
    'Late-night start hour',
    0,
    23,
    { integer: true },
  );
  settings.lateNightEndHour = readNumber(
    input.lateNightEndHour ?? settings.lateNightEndHour,
    'Late-night end hour',
    0,
    23,
    { integer: true },
  );
  return settings;
}

export function normalizeTrip(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new FareError('Trip must be an object.');
  }
  let vehicleType = input.vehicleType;
  if (vehicleType == null || vehicleType === '') vehicleType = 'sedan';
  if (vehicleType !== 'sedan' && vehicleType !== 'suv') {
    throw new FareError('Vehicle must be sedan or SUV.');
  }
  const pickup = readPickup(input.pickupAt);
  return {
    customerName: readText(input.customerName, 80),
    pickup: readText(input.pickup, 160),
    dropoff: readText(input.dropoff, 160),
    miles: readNumber(input.miles, 'Miles', 0, 500),
    minutes: readNumber(input.minutes, 'Minutes', 0, 720),
    pickupAt: pickup?.iso ?? null,
    hour: pickup?.hour ?? null,
    passengers: readNumber(input.passengers, 'Passengers', 1, 8, { integer: true }),
    vehicleType,
    roundTrip: readBool(input.roundTrip),
    airportPickup: readBool(input.airportPickup),
    extraStops: readNumber(input.extraStops, 'Extra stops', 0, 10, {
      integer: true,
      required: false,
      fallback: 0,
    }),
    waitMinutes: readNumber(input.waitMinutes, 'Wait time', 0, 240, {
      required: false,
      fallback: 0,
    }),
  };
}

export function assertQuotable(trip) {
  if (!trip.pickup) throw new FareError('Pickup is required.', { incomplete: true });
  if (!trip.dropoff) throw new FareError('Drop-off is required.', { incomplete: true });
  if (!trip.pickupAt) throw new FareError('Pickup date and time is required.', { incomplete: true });
}

function line(id, label, detail, amountCents) {
  return { id, label, detail, cents: amountCents };
}

function formatMultiplier(value) {
  return String(roundTo(value, 2));
}

function formatPercent(value) {
  return String(roundTo(value, 2));
}

export function calculateFare(tripInput, settingsInput = DEFAULT_SETTINGS) {
  const trip = normalizeTrip(tripInput);
  const settings = normalizeSettings(settingsInput);
  const baseCents = cents(settings.baseFare);
  const distanceCents = Math.round(trip.miles * cents(settings.perMile));
  const timeCents = Math.round(trip.minutes * cents(settings.perMinute));
  const metered = baseCents + distanceCents + timeCents;
  const supplementRate = (cents(settings.suvMultiplier) - 100) / 100;
  const suvCents = trip.vehicleType === 'suv' ? Math.round(metered * supplementRate) : 0;
  const airportCents = trip.airportPickup ? cents(settings.airportFee) : 0;
  const stopsCents = Math.round(trip.extraStops * cents(settings.perStopFee));
  const waitCents = Math.round(trip.waitMinutes * cents(settings.waitPerMinute));
  const beforeLate = metered + suvCents + airportCents + stopsCents + waitCents;
  const lateNight = isLateNightHour(trip.hour, settings.lateNightStartHour, settings.lateNightEndHour);
  const lateCents = lateNight
    ? Math.round((beforeLate * settings.lateNightSurchargePercent) / 100)
    : 0;
  let oneWayCents = beforeLate + lateCents;
  const minimumCents = cents(settings.minimumFare);
  const minimumApplied = oneWayCents < minimumCents;
  const minimumAdjustment = minimumApplied ? minimumCents - oneWayCents : 0;
  if (minimumApplied) oneWayCents = minimumCents;

  const lines = [
    line('base', 'Base fare', '', baseCents),
    line('distance', 'Distance', `${formatQuantity(trip.miles)} mi × ${formatUsd(cents(settings.perMile))}`, distanceCents),
    line('time', 'Time', `${formatQuantity(trip.minutes)} min × ${formatUsd(cents(settings.perMinute))}`, timeCents),
  ];
  if (suvCents !== 0) {
    lines.push(line(
      'suv',
      'SUV supplement',
      `× ${formatMultiplier(settings.suvMultiplier)} on base, distance, and time`,
      suvCents,
    ));
  }
  if (airportCents !== 0) lines.push(line('airport', 'Airport pickup', '', airportCents));
  if (stopsCents !== 0) {
    lines.push(line(
      'stops',
      'Extra stops',
      `${formatQuantity(trip.extraStops)} × ${formatUsd(cents(settings.perStopFee))}`,
      stopsCents,
    ));
  }
  if (waitCents !== 0) {
    lines.push(line(
      'wait',
      'Wait time',
      `${formatQuantity(trip.waitMinutes)} min × ${formatUsd(cents(settings.waitPerMinute))}`,
      waitCents,
    ));
  }
  if (lateCents !== 0) {
    lines.push(line('lateNight', 'Late-night surcharge', `${formatPercent(settings.lateNightSurchargePercent)}%`, lateCents));
  }
  if (minimumAdjustment !== 0) {
    lines.push(line('minimum', 'Minimum fare', `Raised to ${formatUsd(minimumCents)}`, minimumAdjustment));
  }

  let discountCents = 0;
  let totalCents = oneWayCents;
  if (trip.roundTrip) {
    lines.push(line('return', 'Return trip', 'Same as the one-way total', oneWayCents));
    const doubled = oneWayCents * 2;
    discountCents = Math.round((doubled * settings.roundTripDiscountPercent) / 100);
    if (discountCents !== 0) {
      lines.push(line(
        'roundTripDiscount',
        'Round-trip discount',
        `${formatPercent(settings.roundTripDiscountPercent)}%`,
        -discountCents,
      ));
    }
    totalCents = doubled - discountCents;
  }

  const summed = lines.reduce((sum, item) => sum + item.cents, 0);
  if (summed !== totalCents) {
    throw new FareError('Fare lines did not add up. Check the rate card.');
  }

  return {
    lines,
    totalCents,
    oneWayCents,
    flags: {
      lateNight,
      roundTrip: trip.roundTrip,
      vehicleType: trip.vehicleType,
      minimumApplied,
      overCapacity: trip.passengers > VEHICLE_CAPACITY[trip.vehicleType],
      capacity: VEHICLE_CAPACITY[trip.vehicleType],
    },
  };
}
