import {
  DEFAULT_SETTINGS,
  FareError,
  VEHICLE_CAPACITY,
  calculateFare,
  formatUsd,
  normalizeSettings,
  normalizeTrip,
} from '/lib/fare.js';

const STORAGE_KEY = 'shoreline-rate-card-v1';

const SAMPLE = {
  customerName: 'Jordan Hale',
  pickup: '218 Riverview Lane, North Venice, FL',
  dropoff: 'Sarasota-Bradenton International (SRQ)',
  miles: '24',
  minutes: '38',
  pickupAt: '2026-12-08T15:30',
  passengers: '2',
  vehicleType: 'sedan',
  roundTrip: false,
  airportPickup: false,
  extraStops: '1',
  waitMinutes: '10',
};

const tripForm = document.querySelector('#trip-form');
const settingsForm = document.querySelector('#settings-form');
const dialog = document.querySelector('#rates-dialog');
const linesEl = document.querySelector('#lines');
const totalEl = document.querySelector('#total');
const grandEl = document.querySelector('#grand-total');
const metaEl = document.querySelector('#total-meta');
const fareError = document.querySelector('#fare-error');
const capacityNote = document.querySelector('#capacity-note');
const writeBtn = document.querySelector('#write-quote');
const quoteBlocked = document.querySelector('#quote-blocked');
const quoteError = document.querySelector('#quote-error');
const quoteResult = document.querySelector('#quote-result');
const sourceBadge = document.querySelector('#source-badge');
const quoteText = document.querySelector('#quote-text');
const staleNote = document.querySelector('#stale-note');
const copyBtn = document.querySelector('#copy-quote');
const toneSelect = document.querySelector('#tone');
const settingsError = document.querySelector('#settings-error');

let settings = loadSettings();
let writing = false;
let quoteSnapshot = '';
let quoteVisible = false;

fillSettingsForm(settings);
render();

tripForm.addEventListener('submit', (event) => event.preventDefault());
tripForm.addEventListener('input', render);
document.querySelector('#load-sample').addEventListener('click', () => {
  applyTrip(SAMPLE);
  render();
});
document.querySelector('#clear-trip').addEventListener('click', () => {
  applyTrip({
    customerName: '',
    pickup: '',
    dropoff: '',
    miles: '',
    minutes: '',
    pickupAt: '',
    passengers: '1',
    vehicleType: 'sedan',
    roundTrip: false,
    airportPickup: false,
    extraStops: '0',
    waitMinutes: '0',
  });
  render();
});

document.querySelector('#open-rates').addEventListener('click', () => dialog.showModal());
document.querySelector('#close-rates').addEventListener('click', () => dialog.close());
document.querySelector('#done-rates').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

settingsForm.addEventListener('submit', (event) => event.preventDefault());
settingsForm.addEventListener('input', () => {
  try {
    const next = normalizeSettings(readSettingsForm());
    settings = next;
    saveSettings(next);
    settingsError.hidden = true;
  } catch (error) {
    settingsError.hidden = false;
    settingsError.textContent = error instanceof FareError
      ? error.message
      : 'Those rates could not be saved.';
  }
  render();
});
document.querySelector('#reset-rates').addEventListener('click', () => {
  settings = normalizeSettings(DEFAULT_SETTINGS);
  fillSettingsForm(settings);
  saveSettings(settings);
  settingsError.hidden = true;
  render();
});

toneSelect.addEventListener('change', render);
document.querySelectorAll('input[name="format"]').forEach((input) => {
  input.addEventListener('change', render);
});

writeBtn.addEventListener('click', async () => {
  const current = collect();
  if (!current.quotable || writing) return;
  writing = true;
  quoteError.hidden = true;
  writeBtn.disabled = true;
  writeBtn.textContent = 'Writing…';
  const sent = snapshot(current.trip);
  try {
    const response = await fetch('/api/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trip: current.trip,
        settings,
        format: selectedFormat(),
        tone: toneSelect.value,
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload?.error || 'Could not write the quote.');
    }
    quoteText.textContent = payload.message;
    sourceBadge.textContent = payload.source === 'grok'
      ? `Written by Grok · ${payload.model}`
      : 'Built-in template';
    sourceBadge.className = `badge ${payload.source === 'grok' ? 'grok' : 'template'}`;
    quoteResult.hidden = false;
    quoteVisible = true;
    quoteSnapshot = sent;
    copyBtn.textContent = 'Copy';
    render();
  } catch (error) {
    quoteError.hidden = false;
    quoteError.textContent = error.message || 'Could not write the quote.';
  } finally {
    writing = false;
    writeBtn.textContent = 'Write quote with Grok';
    render();
  }
});

copyBtn.addEventListener('click', async () => {
  const text = quoteText.textContent || '';
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      if (!copied) throw new Error('Copy failed');
    }
    copyBtn.textContent = 'Copied';
    setTimeout(() => {
      if (copyBtn.textContent === 'Copied') copyBtn.textContent = 'Copy';
    }, 2000);
  } catch {
    quoteError.hidden = false;
    quoteError.textContent = 'Could not copy. Select the message and copy it manually.';
  }
});

function applyTrip(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = tripForm.elements.namedItem(key);
    if (!field) continue;
    if (field.type === 'checkbox') field.checked = Boolean(value);
    else field.value = value;
  }
}

function selectedFormat() {
  const picked = tripForm.ownerDocument.querySelector('input[name="format"]:checked');
  return picked ? picked.value : 'sms';
}

function readSettingsForm() {
  const raw = {};
  for (const element of settingsForm.elements) {
    if (element.name && Object.hasOwn(DEFAULT_SETTINGS, element.name)) raw[element.name] = element.value;
  }
  return raw;
}

function fillSettingsForm(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = settingsForm.elements.namedItem(key);
    if (field) field.value = value;
  }
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeSettings(DEFAULT_SETTINGS);
    return normalizeSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
  } catch {
    return normalizeSettings(DEFAULT_SETTINGS);
  }
}

function saveSettings(values) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch {
    /* Private mode can refuse storage. The quote still uses the rates on screen. */
  }
}

function collect() {
  const raw = {
    customerName: tripForm.customerName.value,
    pickup: tripForm.pickup.value,
    dropoff: tripForm.dropoff.value,
    miles: tripForm.miles.value,
    minutes: tripForm.minutes.value,
    pickupAt: tripForm.pickupAt.value,
    passengers: tripForm.passengers.value,
    vehicleType: tripForm.vehicleType.value,
    roundTrip: tripForm.roundTrip.checked,
    airportPickup: tripForm.airportPickup.checked,
    extraStops: tripForm.extraStops.value,
    waitMinutes: tripForm.waitMinutes.value,
  };
  try {
    const trip = normalizeTrip(raw);
    const breakdown = calculateFare(trip, settings);
    const quotable = Boolean(trip.pickup && trip.dropoff && trip.pickupAt);
    return { ok: true, trip, breakdown, quotable };
  } catch (error) {
    return {
      ok: false,
      incomplete: error instanceof FareError ? error.incomplete : false,
      message: error instanceof FareError ? error.message : 'This trip could not be priced.',
    };
  }
}

function snapshot(trip) {
  return JSON.stringify({
    trip,
    settings,
    format: selectedFormat(),
    tone: toneSelect.value,
  });
}

function vehicleName(type) {
  return type === 'suv' ? 'SUV' : 'Sedan';
}

function renderLines(items) {
  linesEl.replaceChildren();
  for (const item of items) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'line-label';
    label.textContent = item.label;
    const detail = document.createElement('span');
    detail.className = 'line-detail';
    detail.textContent = item.detail;
    const amount = document.createElement('span');
    amount.className = `line-amt${item.cents < 0 ? ' neg' : ''}`;
    amount.textContent = formatUsd(item.cents);
    row.append(label, detail, amount);
    linesEl.append(row);
  }
}

function showTotal(text) {
  totalEl.textContent = text;
  grandEl.textContent = text;
}

function render() {
  const current = collect();
  if (!current.ok) {
    showTotal('—');
    metaEl.textContent = '';
    linesEl.replaceChildren();
    capacityNote.hidden = true;
    fareError.hidden = false;
    fareError.textContent = current.message;
    fareError.classList.toggle('muted', current.incomplete);
    writeBtn.disabled = true;
    quoteBlocked.hidden = false;
    staleNote.hidden = true;
    return;
  }

  fareError.hidden = true;
  const money = formatUsd(current.breakdown.totalCents);
  showTotal(money);
  const way = current.trip.roundTrip ? 'round trip' : 'one way';
  const people = current.trip.passengers === 1 ? '1 passenger' : `${current.trip.passengers} passengers`;
  const bits = [vehicleName(current.trip.vehicleType), people, way];
  if (current.breakdown.flags.lateNight) bits.push('late night');
  if (current.breakdown.flags.minimumApplied) bits.push('minimum fare');
  metaEl.textContent = bits.join(' · ');
  renderLines(current.breakdown.lines);

  if (current.breakdown.flags.overCapacity) {
    const seats = VEHICLE_CAPACITY[current.trip.vehicleType];
    capacityNote.hidden = false;
    capacityNote.textContent = `A ${vehicleName(current.trip.vehicleType).toLowerCase()} usually seats ${seats}. You can still send the quote.`;
  } else {
    capacityNote.hidden = true;
  }

  writeBtn.disabled = writing || !current.quotable;
  quoteBlocked.hidden = current.quotable;
  staleNote.hidden = !quoteVisible || snapshot(current.trip) === quoteSnapshot;
}
