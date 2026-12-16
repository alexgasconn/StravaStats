import { fetchGarminHrv, GarminError } from '../scripts/garmin-client.mjs';
import { respondWithGarmin } from './_garmin.js';

export default function handler(req, res) {
    return respondWithGarmin(req, res, () => {
        const endDate = req.body?.endDate;
        const millis = typeof endDate === 'string' ? Date.parse(`${endDate}T00:00:00Z`) : NaN;
        const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
        if (!Number.isFinite(millis) || Math.abs(millis - today) > 86400000) {
            throw new GarminError('HRV end date must be today', 400);
        }
        return fetchGarminHrv(process.env.GARMIN_API_KEY, endDate);
    });
}
