let speedInsightsInitialized = false;

export async function setupSpeedInsights() {
    if (speedInsightsInitialized || typeof window === 'undefined' ||
        ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
        return;
    }

    speedInsightsInitialized = true;
    try {
        const { injectSpeedInsights } = await import('https://esm.sh/@vercel/speed-insights@2.0.0');
        injectSpeedInsights();
    } catch (error) {
        console.warn('Speed Insights unavailable:', error);
    }
}

setupSpeedInsights();