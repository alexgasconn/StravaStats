import { fetchWeightSheet } from '../scripts/weight-sheet.mjs';

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
    try {
        return res.status(200).json(await fetchWeightSheet());
    } catch (error) {
        console.error('Weight sheet request failed:', error.message);
        return res.status(502).json({ error: 'Could not load the weight sheet' });
    }
}
