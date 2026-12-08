import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DEPTS,
  INITIAL_ANALYSIS,
  buildCsvContent,
  buildGrievanceLetter,
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeEscalationLevel,
  detectHotspot,
  findNearbyDuplicate,
  generateUniqueTicketId,
  getGaugeOffset,
  haversineMeters,
  isEmergencyHazard,
  seedTicketsNear,
  validateCitizenNotes,
} from './civicLogic';

test('haversineMeters computes accurate short and zero distances', () => {
  assert.equal(haversineMeters(28.6139, 77.209, 28.6139, 77.209), 0);
  const dist = haversineMeters(28.6139, 77.209, 28.6143, 77.209);
  assert.ok(dist > 40 && dist < 50, `Expected ~44.5m, got ${dist}`);
});

test('computeEscalationLevel calculates remaining hours and breach tiers', () => {
  const now = 1_700_000_000_000;
  const ok = computeEscalationLevel(
    { st: 'Reported', slaHours: 48, createdAt: now - 3600_000 * 10 },
    now
  );
  assert.equal(ok.breached, false);
  assert.equal(ok.level, 'L1: Junior Engineer');
  assert.equal(ok.label, '38h left');

  const l2 = computeEscalationLevel(
    { st: 'Dispatched', slaHours: 4, createdAt: now - 3600_000 * 10 },
    now
  );
  assert.equal(l2.breached, true);
  assert.equal(l2.level, 'L2: SDO Escalated');

  const l4 = computeEscalationLevel(
    { st: 'In Progress', slaHours: 4, createdAt: now - 3600_000 * 60 },
    now
  );
  assert.equal(l4.breached, true);
  assert.equal(l4.level, 'L4: Commissioner');

  const closed = computeEscalationLevel(
    { st: 'Resolved', slaHours: 4, createdAt: now - 3600_000 * 100 },
    now
  );
  assert.equal(closed.breached, false);
  assert.equal(closed.label, 'Closed');
});

test('findNearbyDuplicate detects open same-category tickets within 50m', () => {
  const tickets = seedTicketsNear(28.6139, 77.209, 'New Delhi', 'Connaught Place');
  const dup = findNearbyDuplicate(tickets, 'Road', 28.61395, 77.20905, 50);
  assert.equal(dup?.id, 'CP-2026-1208-001');

  const noDup = findNearbyDuplicate(tickets, 'Drainage', 28.61395, 77.20905, 50);
  assert.equal(noDup, undefined);
});

test('generateUniqueTicketId avoids collisions', () => {
  const tickets = seedTicketsNear(28.6139, 77.209, 'New Delhi', 'Connaught Place');
  const id = generateUniqueTicketId(tickets, 'CP-2026-1208-001');
  assert.equal(id, 'CP-2026-1208-004');
});

test('buildGrievanceLetter supports EN, HI, PA and anonymous toggle', () => {
  const en = buildGrievanceLetter({
    analysis: INITIAL_ANALYSIS,
    dept: DEFAULT_DEPTS.Road,
    city: 'Chandigarh',
    ward: 'Sector 17',
    lat: 30.741,
    lng: 76.782,
    lang: 'en',
    anonymous: true,
  });
  assert.match(en, /Public Works Department/);
  assert.match(en, /Anonymous Citizen Shield/);

  const hi = buildGrievanceLetter({
    analysis: INITIAL_ANALYSIS,
    dept: DEFAULT_DEPTS.Road,
    city: 'Chandigarh',
    ward: 'Sector 17',
    lat: 30.741,
    lng: 76.782,
    lang: 'hi',
    anonymous: false,
  });
  assert.match(hi, /सेवा में/);

  const pa = buildGrievanceLetter({
    analysis: INITIAL_ANALYSIS,
    dept: DEFAULT_DEPTS.Road,
    city: 'Chandigarh',
    ward: 'Sector 17',
    lat: 30.741,
    lng: 76.782,
    lang: 'pa',
    anonymous: false,
  });
  assert.match(pa, /ਸੇਵਾ ਵਿਖੇ/);
});

test('metrics, breakdown, hotspot, CSV, and emergency detection work accurately', () => {
  const now = 1_700_000_000_000;
  const tickets = seedTicketsNear(28.6139, 77.209, 'New Delhi', 'Connaught Place', now);
  const metrics = computeDashboardMetrics(tickets, now);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.critical, 2);
  assert.equal(metrics.resolved, 1);
  assert.equal(metrics.resolvedPct, 33);

  const breakdown = computeCategoryBreakdown(tickets);
  assert.equal(breakdown.segments.length, 4);

  const hotspot = detectHotspot(tickets);
  assert.equal(hotspot?.ward, 'Connaught Place');
  assert.equal(hotspot?.count, 3);

  assert.equal(isEmergencyHazard(INITIAL_ANALYSIS), false);
  assert.equal(
    isEmergencyHazard({
      category: 'Electrical',
      sub_category: 'Live Wire',
      root_cause: 'Sparking feeder',
    }),
    true
  );

  assert.equal(validateCitizenNotes('Broken manhole cover').ok, true);
  assert.equal(validateCitizenNotes('spam test123').ok, false);

  assert.equal(getGaugeOffset(100), 8);
  assert.equal(getGaugeOffset(0), 226);

  const csv = buildCsvContent(tickets);
  assert.match(csv, /^"ID","Category"/);
  assert.match(csv, /"CP-2026-1208-001"/);
});
