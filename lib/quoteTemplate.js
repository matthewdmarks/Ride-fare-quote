import { formatQuantity, formatUsd, VEHICLE_CAPACITY } from './fare.js';

export const SERVICE_AREA = 'Sarasota & North Venice';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function vehicleLabel(vehicleType) {
  return vehicleType === 'suv' ? 'SUV' : 'Sedan';
}

export function formatWhen(pickupAt) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(pickupAt || '');
  if (!match) return { long: 'the scheduled time', short: 'scheduled time' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = match[5];
  const date = new Date(year, month - 1, day);
  const hour12 = hour % 12 || 12;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const clock = `${hour12}:${minute} ${ampm}`;
  return {
    long: `${WEEKDAYS[date.getDay()]}, ${MONTHS[month - 1]} ${day}, ${year} at ${clock}`,
    short: `${WEEKDAYS_SHORT[date.getDay()]}, ${MONTHS_SHORT[month - 1]} ${day}, ${clock}`,
  };
}

function unitPhrase(quantity, singular, plural) {
  const label = formatQuantity(quantity);
  return `${label} ${label === '1' ? singular : plural}`;
}

function factLine(trip) {
  const miles = `${unitPhrase(trip.miles, 'mile', 'miles')}${trip.roundTrip ? ' each way' : ''}`;
  const minutes = unitPhrase(trip.minutes, 'minute', 'minutes');
  const people = unitPhrase(trip.passengers, 'passenger', 'passengers');
  return `${vehicleLabel(trip.vehicleType)} · ${people} · ${miles} · about ${minutes}`;
}

function extraBits(trip, flags) {
  const parts = [];
  if (trip.airportPickup) parts.push('airport pickup');
  if (trip.extraStops === 1) parts.push('1 extra stop');
  else if (trip.extraStops > 1) parts.push(`${trip.extraStops} extra stops`);
  if (trip.waitMinutes) parts.push(`${unitPhrase(trip.waitMinutes, 'minute', 'minutes')} of wait time`);
  if (flags.lateNight) parts.push('late-night rate');
  return parts;
}

function capacitySentence(trip) {
  const seats = VEHICLE_CAPACITY[trip.vehicleType];
  if (trip.passengers <= seats) return '';
  return `A ${vehicleLabel(trip.vehicleType).toLowerCase()} usually seats ${seats}.`;
}

function itemized(breakdown) {
  return breakdown.lines
    .map((item) => {
      const detail = item.detail ? ` (${item.detail})` : '';
      return `${item.label}${detail}: ${formatUsd(item.cents)}`;
    })
    .join('\n');
}

function signoff(settings) {
  return [settings.companyName, SERVICE_AREA, settings.companyPhone].filter(Boolean).join('\n');
}

export function buildTemplateQuote({ trip, breakdown, settings, format, tone }) {
  const when = formatWhen(trip.pickupAt);
  const extras = extraBits(trip, breakdown.flags);
  const capacity = capacitySentence(trip);
  const total = formatUsd(breakdown.totalCents);
  const name = trip.customerName;
  let body;

  if (tone === 'brief') {
    const lines = [
      name ? `${name} — ${settings.companyName} quote` : `${settings.companyName} quote`,
      '',
      when.long,
      `${trip.pickup} → ${trip.dropoff}`,
      factLine(trip),
    ];
    if (extras.length) lines.push(extras.join(' · '));
    if (capacity) lines.push(capacity);
    lines.push('', `Total ${total}`, '', 'Reply YES to book.', settings.companyName);
    body = lines.join('\n');
  } else if (tone === 'warm') {
    const lines = [
      name ? `Hi ${name},` : 'Hi,',
      '',
      `We would be glad to drive you on ${when.long}.`,
      '',
      `Pickup at ${trip.pickup}`,
      `Drop-off at ${trip.dropoff}`,
      `${factLine(trip)}.`,
    ];
    if (extras.length) lines.push(`Includes ${extras.join(', ')}.`);
    if (capacity) lines.push(capacity);
    lines.push(
      '',
      itemized(breakdown),
      '',
      `Your total is ${total}.`,
      '',
      'Reply and we will get you on the schedule.',
      '',
      signoff(settings),
    );
    body = lines.join('\n');
  } else {
    const lines = [
      name ? `Hello ${name},` : 'Hello,',
      '',
      `${settings.companyName} quote`,
      when.long,
      '',
      `Pickup: ${trip.pickup}`,
      `Drop-off: ${trip.dropoff}`,
      factLine(trip),
    ];
    if (extras.length) lines.push(extras.join(' · '));
    if (capacity) lines.push(capacity);
    lines.push(
      '',
      itemized(breakdown),
      '',
      `Total: ${total}`,
      '',
      'This is the full fare from our rate card. Reply if you would like to book.',
      '',
      signoff(settings),
    );
    body = lines.join('\n');
  }

  if (format === 'email') {
    return `Subject: Ride quote · ${when.short} · ${total}\n\n${body}`;
  }
  return body;
}

export function buildTripSheet({ trip, breakdown, settings, format, tone }) {
  const when = formatWhen(trip.pickupAt);
  const items = breakdown.lines
    .map((item) => `- ${item.label}${item.detail ? ` (${item.detail})` : ''}: ${formatUsd(item.cents)}`)
    .join('\n');
  return [
    `Format: ${format === 'email' ? 'email' : 'text message'}`,
    `Tone: ${tone}`,
    `Company: ${settings.companyName}`,
    `Phone: ${settings.companyPhone || '(none)'}`,
    `Service area: ${SERVICE_AREA}, Florida`,
    `Customer: ${trip.customerName || '(no name)'}`,
    `Pickup: ${trip.pickup}`,
    `Drop-off: ${trip.dropoff}`,
    `When: ${when.long}`,
    `Vehicle: ${vehicleLabel(trip.vehicleType)}`,
    `Passengers: ${trip.passengers}`,
    `Usual seats for this vehicle: ${VEHICLE_CAPACITY[trip.vehicleType]}`,
    `Distance: ${unitPhrase(trip.miles, 'mile', 'miles')}${trip.roundTrip ? ' each way' : ''}`,
    `Time: about ${unitPhrase(trip.minutes, 'minute', 'minutes')}${trip.roundTrip ? ' each way' : ''}`,
    `Round trip: ${trip.roundTrip ? 'yes' : 'no'}`,
    `Airport pickup: ${trip.airportPickup ? 'yes' : 'no'}`,
    `Extra stops: ${trip.extraStops}`,
    `Wait time minutes: ${formatQuantity(trip.waitMinutes)}`,
    `Late night: ${breakdown.flags.lateNight ? 'yes' : 'no'}`,
    '',
    'Itemized fare (authoritative — do not change any amount):',
    items,
    `Total: ${formatUsd(breakdown.totalCents)}`,
  ].join('\n');
}
