import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchGarminActivities, fetchGarminHrv, GarminError, normalizeGarminActivity } from './garmin-client.mjs';

const activity = {
  activityId: 123,
  activityName: 'Test activity',
  activityType: { typeKey: 'lap_swimming' },
  startTimeLocal: '2026-01-02 10:00:00',
  startTimeGMT: '2026-01-02 09:00:00',
  distance: 1000,
  duration: 2000,
  elapsedDuration: 2100,
  poolLength: 2500,
  averageHR: 140
};
const reply = (body, status = 200, headers = {}) => ({ status, headers, body });

test('normalizes summary units, dates and sports without GPS', () => {
  const result = normalizeGarminActivity({ ...activity, startLatitude: 1, startLongitude: 2 });
  assert.equal(result.type, 'Swim');
  assert.equal(result.sport_type, 'PoolSwim');
  assert.equal(result.pool_length, 25);
  assert.equal(result.start_date_local, '2026-01-02T10:00:00');
  assert.equal(result.start_date, '2026-01-02T09:00:00Z');
  assert.equal(result.moving_time, 2000);
  assert.equal(result.average_heartrate, 140);
  assert.equal('start_latlng' in result, false);
  assert.equal(normalizeGarminActivity({ ...activity, activityType: { typeKey: 'mountain_biking' } }).type, 'Ride');
  assert.equal(normalizeGarminActivity({ ...activity, activityType: { typeKey: 'strength_training' } }).type, 'WeightTraining');
  assert.throws(() => normalizeGarminActivity({ ...activity, startTimeLocal: null, startTimeGMT: null }), GarminError);
});

test('exchanges plain token and follows activity pages', async () => {
  const calls = [];
  const request = async (path, options) => {
    calls.push({ path, options });
    if (calls.length === 1) return reply(' temporary-token ');
    if (calls.length === 2) return reply(JSON.stringify(Array(100).fill(activity)));
    return reply(JSON.stringify([activity]));
  };
  const result = await fetchGarminActivities(' key ', request);
  assert.equal(result.activities.length, 101);
  assert.equal(result.limitReached, false);
  assert.equal(calls[0].options.headers.Authorization, 'ApiKey key');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer temporary-token');
  assert.match(calls[2].path, /start=100&limit=100/);
});

test('handles JSON token, limit and rate limiting without retrying', async () => {
  let calls = 0;
  const result = await fetchGarminActivities('key', async () => {
    calls++;
    return calls === 1
      ? reply('{"access_token":"token"}', 200, { 'content-type': 'application/json' })
      : reply(JSON.stringify(Array(100).fill(activity)));
  });
  assert.equal(result.activities.length, 5000);
  assert.equal(result.limitReached, true);
  assert.equal(calls, 51);

  calls = 0;
  await assert.rejects(fetchGarminActivities('key', async () => {
    calls++;
    return reply('', 429, { 'retry-after': '60' });
  }), error => error.status === 429 && error.retryAfter === '60');
  assert.equal(calls, 1);
});

test('surfaces authentication and malformed activity errors', async () => {
  await assert.rejects(fetchGarminActivities('key', async () => reply('', 401)), error => error.status === 401);
  let calls = 0;
  await assert.rejects(fetchGarminActivities('key', async () => ++calls === 1
    ? reply('token')
    : reply('{}')), /invalid page/);
  await assert.rejects(fetchGarminActivities('', async () => reply('')), /not configured/);
});

test('loads 28 HRV dates and retains readings without a baseline', async () => {
  const paths = [];
  const result = await fetchGarminHrv('key', '2026-01-28', async (path, options) => {
    paths.push(path);
    if (paths.length === 1) return reply('token');
    assert.equal(options.headers.Authorization, 'Bearer token');
    const date = path.slice(-10);
    if (date === '2026-01-27') return reply(JSON.stringify({ hrvSummary: null }));
    return reply(JSON.stringify({ hrvSummary: {
      calendarDate: date, lastNightAvg: 50, weeklyAvg: 55,
      baseline: date === '2026-01-26' ? null : { balancedLow: 45, balancedUpper: 65 }
    } }));
  });
  assert.equal(paths.length, 29);
  assert.equal(result.entries.length, 27);
  assert.equal(result.rangeStart, '2026-01-01');
  assert.equal(result.rangeEnd, '2026-01-28');
  assert.equal(result.entries.find(entry => entry.date === '2026-01-26').referenceLow, null);
  assert.equal(result.entries.at(-1).referenceHigh, 65);
});

test('surfaces HRV rate limits and mismatched dates', async () => {
  let calls = 0;
  await assert.rejects(fetchGarminHrv('key', '2026-01-28', async () => {
    calls++;
    return calls === 1 ? reply('token') : reply('', 429, { 'retry-after': '30' });
  }), error => error.status === 429 && error.retryAfter === '30');
  assert.equal(calls, 5);
  calls = 0;
  await assert.rejects(fetchGarminHrv('key', '2026-01-28', async () => ++calls === 1
    ? reply('token') : reply(JSON.stringify({ hrvSummary: { calendarDate: '2000-01-01', lastNightAvg: 50 } }))), /date does not match/);
  await assert.rejects(fetchGarminHrv('key', '2026-02-31'), /Invalid HRV end date/);
});
