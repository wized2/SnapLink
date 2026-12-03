/**
 * POST /api/capture
 * Receives multipart/form-data with frontImage, backImage, linkId and metadata.
 * Uploads images to ImgBB, stores URLs in KV. Max 6 captures per link.
 */
const MAX_CAPTURES = 6;

export async function onRequest(context) {
    const { request, env } = context;

    if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    try {
        const formData = await request.formData();
        const linkId = formData.get('linkId');
        const frontFile = formData.get('frontImage');
        const backFile = formData.get('backImage');
        const metadataRaw = formData.get('metadata');

        if (!linkId) {
            return new Response(JSON.stringify({ error: 'Missing linkId' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const linkKey = `link:${linkId}`;
        const linkDataRaw = await env.KV.get(linkKey);
        if (!linkDataRaw) {
            return new Response(JSON.stringify({ error: 'Link not found' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        let linkData;
        try {
            linkData = JSON.parse(linkDataRaw);
        } catch {
            linkData = {};
        }

        let metadata = {};
        try {
            metadata = JSON.parse(metadataRaw || '{}');
        } catch (_) {}

        async function uploadToImgBB(file) {
            if (!file) return null;
            const arrayBuffer = await file.arrayBuffer();
            const bytes = new Uint8Array(arrayBuffer);
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            const base64 = btoa(binary);

            const apiKey = env.IMGBB_API_KEY;
            if (!apiKey) throw new Error('IMGBB_API_KEY environment variable is not set.');

            const imgbbForm = new FormData();
            imgbbForm.append('key', apiKey);
            imgbbForm.append('image', base64);
            imgbbForm.append('name', 'snaplink.jpg');

            const response = await fetch('https://api.imgbb.com/1/upload', {
                method: 'POST',
                body: imgbbForm,
            });
            const data = await response.json();
            if (!data.success) {
                throw new Error(data.error?.message || 'ImgBB upload failed');
            }
            return data.data.url;
        }

        const [frontUrl, backUrl] = await Promise.all([
            uploadToImgBB(frontFile),
            uploadToImgBB(backFile),
        ]);

        const capture = {
            timestamp: Date.now(),
            frontImageUrl: frontUrl,
            backImageUrl: backUrl,
            metadata,
        };

        let captures = Array.isArray(linkData.captures) ? linkData.captures : [];
        while (captures.length >= MAX_CAPTURES) captures.shift();
        captures.push(capture);
        linkData.captures = captures;
        linkData.clickCount = (linkData.clickCount || 0) + 1;
        linkData.lastClickAt = Date.now();
        linkData.maxCaptures = MAX_CAPTURES;

        await env.KV.put(linkKey, JSON.stringify(linkData));

        return new Response(JSON.stringify({
            success: true,
            captureCount: captures.length,
            maxCaptures: MAX_CAPTURES,
            clickCount: linkData.clickCount,
        }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (err) {
        console.error(err);
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}
