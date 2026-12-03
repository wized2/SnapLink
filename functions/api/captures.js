/**
 * GET /api/captures?linkId=xxx
 * Returns link info + capture count. Optionally records a click with ?hit=1
 */
const MAX_CAPTURES = 6;

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const linkId = url.searchParams.get('linkId');
    const hit = url.searchParams.get('hit') === '1';

    if (!linkId) {
        return new Response(JSON.stringify({ error: 'Missing linkId' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    try {
        const key = `link:${linkId}`;
        const raw = await env.KV.get(key);
        if (!raw) {
            return new Response(JSON.stringify({ linkExists: false }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let data;
        try {
            data = JSON.parse(raw);
        } catch {
            data = {};
        }

        if (hit) {
            data.clickCount = (data.clickCount || 0) + 1;
            data.lastClickAt = Date.now();
            await env.KV.put(key, JSON.stringify(data));
        }

        const count = Array.isArray(data.captures) ? data.captures.length : 0;

        return new Response(JSON.stringify({
            linkExists: true,
            redirectUrl: data.redirectUrl,
            capturesCount: count,
            maxCaptures: MAX_CAPTURES,
            clickCount: data.clickCount || 0,
            remaining: Math.max(0, MAX_CAPTURES - count),
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}
