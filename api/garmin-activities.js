import { fetchGarminActivities } from '../scripts/garmin-client.mjs';
import { respondWithGarmin } from './_garmin.js';

export default function handler(req, res) {
    return respondWithGarmin(req, res, () => fetchGarminActivities(process.env.GARMIN_API_KEY));
}
