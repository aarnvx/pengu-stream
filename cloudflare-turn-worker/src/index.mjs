const TURN_CREDENTIAL_TTL_SECONDS = 21600;
const allowedOrigins = new Set([
    'https://pengustream.com',
    'https://www.pengustream.com'
]);

function isAllowedOrigin(origin) {
    if (allowedOrigins.has(origin)) return true;
    try {
        const parsed = new URL(origin);
        return parsed.protocol === 'http:' &&
            (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    } catch (error) {
        return false;
    }
}

function createResponse(body, status, origin) {
    const headers = new Headers({
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'Vary': 'Origin'
    });
    if (isAllowedOrigin(origin)) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Content-Type');
        headers.set('Access-Control-Max-Age', '86400');
    }
    return new Response(JSON.stringify(body), { status, headers });
}

function hasTurnServer(iceServers) {
    return Array.isArray(iceServers) && iceServers.some(function (server) {
        const urls = server && (Array.isArray(server.urls) ? server.urls : [server.urls]);
        return urls && urls.some(function (url) {
            return typeof url === 'string' && /^turns?:/i.test(url);
        }) && typeof server.username === 'string' && server.username.length > 0 &&
            typeof server.credential === 'string' && server.credential.length > 0;
    });
}

export async function handleRequest(request, env, fetchImpl = fetch) {
    const origin = request.headers.get('Origin');
    if (!isAllowedOrigin(origin)) {
        return createResponse({ error: 'Origin not allowed.' }, 403, origin);
    }

    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: {
                'Access-Control-Allow-Origin': origin,
                'Access-Control-Allow-Methods': 'GET, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type',
                'Access-Control-Max-Age': '86400',
                'Cache-Control': 'no-store',
                'Vary': 'Origin'
            }
        });
    }
    if (url.pathname !== '/turn-credentials') {
        return createResponse({ error: 'Not found.' }, 404, origin);
    }
    if (request.method !== 'GET') {
        const response = createResponse({ error: 'Method not allowed.' }, 405, origin);
        response.headers.set('Allow', 'GET, OPTIONS');
        return response;
    }
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) {
        return createResponse({ error: 'TURN service is not configured.' }, 503, origin);
    }
    if (!env.RATE_LIMITER || typeof env.RATE_LIMITER.limit !== 'function') {
        return createResponse({ error: 'Rate limiter is not configured.' }, 503, origin);
    }

    const clientIp = request.headers.get('CF-Connecting-IP');
    if (!clientIp) {
        return createResponse({ error: 'Client address is unavailable.' }, 400, origin);
    }
    const rateLimit = await env.RATE_LIMITER.limit({ key: clientIp });
    if (!rateLimit.success) {
        return createResponse({ error: 'Too many requests. Try again shortly.' }, 429, origin);
    }

    let upstream;
    try {
        upstream = await fetchImpl(
            'https://rtc.live.cloudflare.com/v1/turn/keys/' +
                encodeURIComponent(env.TURN_KEY_ID) +
                '/credentials/generate-ice-servers',
            {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ttl: TURN_CREDENTIAL_TTL_SECONDS })
            }
        );
    } catch (error) {
        console.error('Cloudflare TURN credential request failed.');
        return createResponse({ error: 'TURN credential service is unavailable.' }, 502, origin);
    }

    if (!upstream.ok) {
        console.error('Cloudflare TURN credential request returned HTTP ' + upstream.status + '.');
        return createResponse({ error: 'TURN credential service is unavailable.' }, 502, origin);
    }

    let data;
    try {
        data = await upstream.json();
    } catch (error) {
        console.error('Cloudflare TURN credential response was not valid JSON.');
        return createResponse({ error: 'TURN credential service returned an invalid response.' }, 502, origin);
    }
    if (!data || !hasTurnServer(data.iceServers)) {
        console.error('Cloudflare TURN credential response did not contain usable TURN credentials.');
        return createResponse({ error: 'TURN credential service returned an invalid response.' }, 502, origin);
    }

    return createResponse({
        iceServers: data.iceServers,
        ttl: TURN_CREDENTIAL_TTL_SECONDS
    }, 200, origin);
}

export default {
    fetch(request, env) {
        return handleRequest(request, env);
    }
};
