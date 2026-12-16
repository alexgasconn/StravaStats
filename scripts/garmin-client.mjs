import https from 'node:https';

const BASE_URL = 'https://personal.connectapi.garmin.com';
const PAGE_SIZE = 100;
const MAX_ACTIVITIES = 5000;

export class GarminError extends Error {
  constructor(message, status = 502, retryAfter = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function requestGarmin(path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(`${BASE_URL}${path}`, {
      method,
      headers,
      rejectUnauthorized: true,
      timeout: 20000
    }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) {
          response.destroy(new Error('Garmin response is too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Garmin request timed out')));
    request.on('error', reject);
    request.end();
  });
}

function checkResponse(response, operation) {
  if (response.status >= 200 && response.status < 300) return;
  const status = [401, 403, 429].includes(response.status) ? response.status : 502;
  throw new GarminError(`Garmin ${operation}: HTTP ${response.status}`, status, response.headers['retry-after']);
}

function parseJson(text, operation) {
  try {
    return JSON.parse(text);
  } catch {
    throw new GarminError(`Garmin ${operation}: invalid JSON response`);
  }
}

function sportType(key) {
  const known = {
    running: 'Run', trail_running: 'TrailRun', treadmill_running: 'VirtualRun',
    cycling: 'Ride', indoor_cycling: 'VirtualRide', mountain_biking: 'MountainBikeRide',
    road_biking: 'Ride', gravel_cycling: 'GravelRide',
    lap_swimming: 'PoolSwim', open_water_swimming: 'OpenWaterSwim',
    swimming: 'Swim', walking: 'Walk', hiking: 'Hike',
    strength_training: 'WeightTraining'
  };
  return known[key] || key.split('_').filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join('') || 'Workout';
}

export function normalizeGarminActivity(activity) {
  const date = activity.startTimeLocal || activity.startTimeGMT;
  if (!activity.activityId || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(date)) {
    throw new GarminError('Garmin activity is missing an ID or start date');
  }
  const sport = sportType(activity.activityType?.typeKey || '');
  const type = /swim/i.test(sport) ? 'Swim'
    : /ride/i.test(sport) ? 'Ride'
      : /run/i.test(sport) ? 'Run' : sport;
  const gmt = activity.startTimeGMT?.replace(' ', 'T');
  return {
    source: 'garmin',
    id: activity.activityId,
    name: activity.activityName || sport,
    type,
    sport_type: sport,
    start_date_local: date.replace(' ', 'T'),
    start_date: gmt ? `${gmt.replace(/Z$/, '')}Z` : date.replace(' ', 'T'),
    distance: activity.distance ?? 0,
    moving_time: activity.movingDuration ?? activity.duration ?? 0,
    elapsed_time: activity.elapsedDuration ?? activity.duration ?? 0,
    total_elevation_gain: activity.elevationGain ?? 0,
    average_speed: activity.averageSpeed,
    max_speed: activity.maxSpeed,
    average_heartrate: activity.averageHR,
    max_heartrate: activity.maxHR,
    average_watts: activity.avgPower,
    max_watts: activity.maxPower,
    calories: activity.calories,
    average_cadence: activity.averageRunningCadenceInStepsPerMinute != null
      ? activity.averageRunningCadenceInStepsPerMinute / 2 : undefined,
    pool_length: activity.poolLength != null ? activity.poolLength / 100 : undefined,
    trainer: sport === 'PoolSwim' || sport === 'VirtualRide' || sport === 'VirtualRun'
  };
}

export async function exchangeGarminToken(key, request = requestGarmin) {
  if (!key?.trim()) throw new GarminError('GARMIN_API_KEY is not configured', 503);
  const auth = await request('/personalapitoken-service/personal-api/personal-api-key/token', {
    method: 'POST',
    headers: { Authorization: `ApiKey ${key.trim()}`, Accept: '*/*' }
  });
  checkResponse(auth, 'authentication');
  const tokenData = (auth.headers['content-type'] || '').includes('json')
    ? parseJson(auth.body, 'authentication') : auth.body.trim();
  const token = typeof tokenData === 'string' ? tokenData : tokenData?.access_token ?? tokenData?.accessToken;
  if (typeof token !== 'string' || !token.trim()) throw new GarminError('Garmin authentication: unrecognized token');
  return token.trim();
}

export async function fetchGarminActivities(key, request = requestGarmin) {
  const token = await exchangeGarminToken(key, request);
  const activities = [];
  for (let start = 0; start < MAX_ACTIVITIES; start += PAGE_SIZE) {
    const response = await request(`/activitylist-service/activities/search/activities?start=${start}&limit=${PAGE_SIZE}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    });
    checkResponse(response, 'activities');
    const page = parseJson(response.body, 'activities');
    if (!Array.isArray(page) || page.length > PAGE_SIZE) throw new GarminError('Garmin activities: invalid page');
    activities.push(...page.map(normalizeGarminActivity));
    if (page.length < PAGE_SIZE) break;
  }
  return { activities, limitReached: activities.length === MAX_ACTIVITIES };
}

export async function fetchGarminHrv(key, endDate, request = requestGarmin) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new GarminError('Invalid HRV end date', 400);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== endDate) {
    throw new GarminError('Invalid HRV end date', 400);
  }
  const token = await exchangeGarminToken(key, request);
  const entries = [];
  for (let offset = 0; offset < 28; offset += 4) {
    const batch = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
      const date = new Date(end.getTime() - (offset + index) * 86400000).toISOString().slice(0, 10);
      const response = await request(`/hrv-service/hrv/${date}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
      });
      checkResponse(response, 'HRV');
      const data = parseJson(response.body, 'HRV');
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new GarminError('Garmin HRV: invalid response');
      }
      const summary = data.hrvSummary;
      if (!summary || !Number.isFinite(summary.lastNightAvg) || summary.lastNightAvg <= 0) return null;
      if (summary.calendarDate && summary.calendarDate !== date) {
        throw new GarminError('Garmin HRV: response date does not match request');
      }
      const low = summary.baseline?.balancedLow;
      const high = summary.baseline?.balancedUpper;
      const hasBaseline = Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low;
      return {
        date,
        nightly: summary.lastNightAvg,
        avg7: Number.isFinite(summary.weeklyAvg) && summary.weeklyAvg > 0 ? summary.weeklyAvg : null,
        referenceLow: hasBaseline ? low : null,
        referenceHigh: hasBaseline ? high : null
      };
    }));
    entries.push(...batch.filter(Boolean));
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  return { entries, rangeStart: entries[0]?.date || null, rangeEnd: entries.at(-1)?.date || null };
}
