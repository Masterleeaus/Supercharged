// Booking calendar sync (#354): a booking creates, confirms, moves and cancels an event in each connected
// calendar, through the same connector code and idempotency keys the connectors use. No database, no network.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createGoogleCalendarConnector } = await import('../../server/connectors/calendar/google-calendar.ts');
const { createOutlookCalendarConnector } = await import('../../server/connectors/calendar/outlook.ts');
const { createBookingCalendarSync, createMemoryCalendarEventLinks, eventSummary } = await import('../../server/connectors/calendar/booking-sync.ts');
const { connectedCalendarLister } = await import('../../server/connectors/calendar/booking-sync-wiring.ts');
const { setBookingCalendarSync, notifyBookingCalendars } = await import('../../server/connectors/calendar/booking-sync-hook.ts');
const { ConnectorError } = await import('../../server/connectors/sdk/contract.ts');
const { createBookingService, createMemoryBookingStorage } = await import('../../server/modules/chatbot/bookings/index.ts');

const CO = '11111111-1111-4111-8111-111111111111';
const oauth = { type: 'oauth2', accessToken: 'CAL-SYNC-TEST-TOKEN' };

function fakeGoogle() {
  const events = new Map();
  const calls = [];
  const base = '/calendar/v3/calendars/primary/events';
  const http = async (req) => {
    const u = new URL(req.url);
    calls.push({ method: req.method, path: u.pathname, body: req.body });
    const id = decodeURIComponent(u.pathname.slice(base.length + 1));
    if (req.method === 'POST' && u.pathname === base) {
      const body = JSON.parse(req.body);
      if (events.has(body.id)) return { status: 409, headers: {}, body: '{}' };
      events.set(body.id, body);
      return { status: 200, headers: {}, body: JSON.stringify(body) };
    }
    if (req.method === 'GET') return events.has(id) ? { status: 200, headers: {}, body: JSON.stringify(events.get(id)) } : { status: 404, headers: {}, body: '' };
    if (req.method === 'PATCH') {
      if (!events.has(id)) return { status: 404, headers: {}, body: '' };
      Object.assign(events.get(id), JSON.parse(req.body));
      return { status: 200, headers: {}, body: JSON.stringify(events.get(id)) };
    }
    if (req.method === 'DELETE') {
      if (!events.delete(id)) return { status: 410, headers: {}, body: '' };
      return { status: 204, headers: {}, body: '' };
    }
    return { status: 500, headers: {}, body: '' };
  };
  return { http, events, calls };
}

function fakeOutlook() {
  const events = new Map();
  const byTransaction = new Map();
  const calls = [];
  let n = 0;
  const http = async (req) => {
    const u = new URL(req.url);
    calls.push({ method: req.method, path: u.pathname, body: req.body });
    if (req.method === 'POST' && u.pathname === '/v1.0/me/events') {
      const body = JSON.parse(req.body);
      const existing = byTransaction.get(body.transactionId);
      if (existing) return { status: 201, headers: {}, body: JSON.stringify(events.get(existing)) };
      const id = `AAMk-${++n}`;
      events.set(id, { id, ...body });
      byTransaction.set(body.transactionId, id);
      return { status: 201, headers: {}, body: JSON.stringify(events.get(id)) };
    }
    const id = decodeURIComponent(u.pathname.replace('/v1.0/me/events/', ''));
    if (req.method === 'PATCH') {
      if (!events.has(id)) return { status: 404, headers: {}, body: '' };
      Object.assign(events.get(id), JSON.parse(req.body));
      return { status: 200, headers: {}, body: JSON.stringify(events.get(id)) };
    }
    if (req.method === 'DELETE') {
      if (!events.delete(id)) return { status: 404, headers: {}, body: '' };
      return { status: 204, headers: {}, body: '' };
    }
    return { status: 500, headers: {}, body: '' };
  };
  return { http, events, calls };
}

function harness({ connected = ['google-calendar', 'outlook-calendar'], credentialsFor } = {}) {
  const google = fakeGoogle();
  const outlook = fakeOutlook();
  const defs = {
    'google-calendar': createGoogleCalendarConnector({ http: google.http }),
    'outlook-calendar': createOutlookCalendarConnector({ http: outlook.http }),
  };
  const links = createMemoryCalendarEventLinks();
  const audit = [];
  const errors = [];
  const sync = createBookingCalendarSync({
    connectedCalendars: async () => connected,
    definitionFor: (id) => defs[id],
    credentialsFor: credentialsFor ?? (async () => oauth),
    links,
    audit: async (r) => void audit.push(r),
    onError: (companyId, connectorId, code) => errors.push({ companyId, connectorId, code }),
  });
  return { google, outlook, links, audit, errors, sync };
}

const booking = (over = {}) => ({
  id: 'appt-0001',
  customerName: 'Alex Customer',
  startsAt: new Date('2026-11-20T23:00:00Z'),
  endsAt: new Date('2026-11-21T00:00:00Z'),
  status: 'confirmed',
  ...over,
});

test('a confirmed booking holds then confirms one event in each connected calendar', async () => {
  const h = harness();
  await h.sync.booked(CO, booking());
  assert.equal(h.google.events.size, 1);
  assert.equal(h.outlook.events.size, 1);
  const g = [...h.google.events.values()][0];
  assert.equal(g.status, 'confirmed');
  assert.equal(g.summary, 'Booking: Alex Customer');
  const o = [...h.outlook.events.values()][0];
  assert.equal(o.showAs, 'busy');
  const rows = h.links.all();
  assert.deepEqual(rows.map((r) => [r.connectorId, r.status]).sort(), [['google-calendar', 'confirmed'], ['outlook-calendar', 'confirmed']]);
  assert.deepEqual(h.errors, []);
});

test('booking twice writes no second event', async () => {
  const h = harness();
  await h.sync.booked(CO, booking());
  const before = h.google.calls.length + h.outlook.calls.length;
  await h.sync.booked(CO, booking());
  assert.equal(h.google.calls.length + h.outlook.calls.length, before);
  assert.equal(h.google.events.size, 1);
  assert.equal(h.outlook.events.size, 1);
});

test('waitlisted bookings write nothing', async () => {
  const h = harness();
  await h.sync.booked(CO, booking({ status: 'waitlisted' }));
  assert.equal(h.google.calls.length + h.outlook.calls.length, 0);
});

test('a move updates the times on the same event, and a cancel deletes it once', async () => {
  const h = harness();
  await h.sync.booked(CO, booking());
  const moved = booking({ startsAt: new Date('2026-11-21T01:00:00Z'), endsAt: new Date('2026-11-21T02:00:00Z') });
  await h.sync.moved(CO, moved);
  const g = [...h.google.events.values()][0];
  assert.equal(g.start.dateTime, '2026-11-21T01:00:00.000Z');
  const o = [...h.outlook.events.values()][0];
  assert.equal(o.start.dateTime.startsWith('2026-11-21T01:00:00'), true);
  assert.ok(h.links.all().every((l) => l.startsAt === '2026-11-21T01:00:00.000Z'));

  await h.sync.cancelled(CO, { ...moved, status: 'cancelled' });
  assert.equal(h.google.events.size, 0);
  assert.equal(h.outlook.events.size, 0);
  assert.ok(h.links.all().every((l) => l.status === 'cancelled'));
  const calls = h.google.calls.length + h.outlook.calls.length;
  await h.sync.cancelled(CO, { ...moved, status: 'cancelled' });
  assert.equal(h.google.calls.length + h.outlook.calls.length, calls);
});

test('only connected calendars are written, and Calendly is never a target', async () => {
  const h = harness({ connected: ['outlook-calendar', 'calendly'] });
  await h.sync.booked(CO, booking());
  assert.equal(h.google.calls.length, 0);
  assert.equal(h.outlook.events.size, 1);
});

test('a calendar that fails is reported with a fixed code and does not stop the others or throw', async () => {
  const h = harness({
    credentialsFor: async (_co, id) => {
      if (id === 'google-calendar') throw new ConnectorError('auth', 'connector is not connected');
      return oauth;
    },
  });
  await h.sync.booked(CO, booking());
  assert.equal(h.outlook.events.size, 1);
  assert.deepEqual(h.errors, [{ companyId: CO, connectorId: 'google-calendar', code: 'not_connected' }]);
  assert.equal(JSON.stringify(h.errors).includes('CAL-SYNC-TEST-TOKEN'), false);
});

test('the event title carries the customer name only, never contact details', () => {
  assert.equal(eventSummary(booking({ customerName: '  ' })), 'Booking');
  const s = eventSummary({ ...booking(), customerEmail: 'alex@example.com', customerPhone: '0400 000 000' });
  assert.equal(s.includes('@'), false);
  assert.equal(s.includes('0400'), false);
});

test('connected calendars: enabled, connected and not paused', async () => {
  const settings = new Map([['google-calendar', { enabled: true }], ['outlook-calendar', { enabled: true }]]);
  const paused = new Set(['outlook-calendar']);
  const lister = connectedCalendarLister({
    registry: { get: (id) => (id === 'google-calendar' || id === 'outlook-calendar' ? { definition: { auth: 'oauth2' } } : undefined) },
    settings: { get: async (_co, id) => settings.get(id) ?? null },
    state: { get: async (_co, id) => ({ paused: paused.has(id), lastSuccessAt: null, lastErrorCode: null, errorCount: 0 }) },
    credentials: { get: async () => ({ sealed: true }) },
    vault: {},
  });
  assert.deepEqual(await lister(CO), ['google-calendar']);
  paused.clear();
  assert.deepEqual(await lister(CO), ['google-calendar', 'outlook-calendar']);
});

test('the booking service tells calendar sync about bookings, promotions and cancels without waiting on it', async () => {
  const seen = [];
  setBookingCalendarSync({
    booked: async (co, b) => void seen.push(['booked', co, b.id, b.status]),
    cancelled: async (co, b) => void seen.push(['cancelled', co, b.id, b.status]),
    moved: async () => { throw new Error('should not be called'); },
  });
  try {
    const service = createBookingService({ storage: createMemoryBookingStorage(), now: () => new Date('2026-11-01T00:00:00Z'), enabled: true });
    const day = { enabled: true, start: '09:00', end: '17:00' };
    const cal = await service.createCalendar(CO, {
      name: 'Front desk', timezone: 'UTC', buffer_minutes: 0,
      availability: { monday: day, tuesday: day, wednesday: day, thursday: day, friday: day, saturday: day, sunday: day },
    });
    const body = (starts) => ({ calendar_id: cal.id, customer_name: 'Alex', customer_email: 'alex@example.com', starts_at: starts, ends_at: new Date(Date.parse(starts) + 3_600_000).toISOString() });
    const a = await service.book(CO, body('2026-11-02T10:00:00.000Z'));
    const w = await service.waitlist(CO, body('2026-11-02T12:00:00.000Z'));
    await service.promote(CO, w.id);
    await service.cancel(CO, a.id, 'Customer asked');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(seen.map((s) => s.slice(0, 1).concat(s.slice(2))), [
      ['booked', a.id, 'confirmed'],
      ['booked', w.id, 'confirmed'],
      ['cancelled', a.id, 'cancelled'],
    ]);

    // A sync that fails or throws never fails the booking.
    setBookingCalendarSync({
      booked: () => { throw new Error('boom'); },
      cancelled: async () => { throw new Error('boom'); },
      moved: async () => undefined,
    });
    const b = await service.book(CO, body('2026-11-02T14:00:00.000Z'));
    await service.cancel(CO, b.id);
    notifyBookingCalendars('moved', CO, b);
  } finally {
    setBookingCalendarSync(null);
  }
});
