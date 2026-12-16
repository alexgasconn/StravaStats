const CACHE_TTL_MS = 60 * 60 * 1000;
const HRV_CACHE_KEY = 'garmin_hrv_cache_v1';
const WEIGHT_CACHE_KEY = 'body_weight_cache_v1';

function readCache(key, date = null) {
    try {
        const cached = JSON.parse(localStorage.getItem(key) || 'null');
        if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS &&
            (!date || cached.date === date) && Array.isArray(cached.data?.entries)) return cached.data;
    } catch (error) {
        console.warn('Could not read dashboard health cache:', error);
    }
    return null;
}

function writeCache(key, data, date = null) {
    try {
        localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), date, data }));
    } catch (error) {
        console.warn('Could not save dashboard health cache:', error);
    }
}

async function fetchData(url, body) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) {
        const retryAfter = response.headers.get('retry-after');
        throw new Error(`${result.error || `HTTP ${response.status}`}${retryAfter ? ` (Retry-After: ${retryAfter})` : ''}`);
    }
    if (!Array.isArray(result.entries)) throw new Error('Invalid dashboard data response');
    return result;
}

export async function fetchDashboardHrv(date, force = false) {
    const cached = !force && readCache(HRV_CACHE_KEY, date);
    if (cached) return cached;
    const result = await fetchData('/api/garmin-hrv', { endDate: date });
    writeCache(HRV_CACHE_KEY, result, date);
    return result;
}

export async function fetchDashboardWeight(force = false) {
    const cached = !force && readCache(WEIGHT_CACHE_KEY);
    if (cached) return cached;
    const result = await fetchData('/api/weight', {});
    writeCache(WEIGHT_CACHE_KEY, result);
    return result;
}

export function clearDashboardHealthCache() {
    localStorage.removeItem(HRV_CACHE_KEY);
    localStorage.removeItem(WEIGHT_CACHE_KEY);
}
