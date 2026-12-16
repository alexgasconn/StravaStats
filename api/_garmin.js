import { GarminError } from '../scripts/garmin-client.mjs';

export async function respondWithGarmin(req, res, operation) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
    try {
        return res.status(200).json(await operation());
    } catch (error) {
        console.error('Garmin request failed:', error.message);
        if (error instanceof GarminError && error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
        return res.status(error instanceof GarminError ? error.status : 502).json({
            error: error instanceof GarminError ? error.message : 'Garmin connection failed'
        });
    }
}
