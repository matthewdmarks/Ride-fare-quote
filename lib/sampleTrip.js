export const sampleTrip = {
  customerName: 'Jordan Hale',
  pickup: '218 Riverview Lane, North Venice, FL',
  dropoff: 'Sarasota-Bradenton International (SRQ)',
  miles: 24,
  minutes: 38,
  pickupAt: '2026-12-08T15:30',
  passengers: 2,
  vehicleType: 'sedan',
  roundTrip: false,
  airportPickup: false,
  extraStops: 1,
  waitMinutes: 10,
};

export function quoteBody(overrides = {}) {
  return {
    trip: { ...sampleTrip, ...overrides.trip },
    settings: overrides.settings || {},
    format: overrides.format || 'sms',
    tone: overrides.tone || 'professional',
  };
}
