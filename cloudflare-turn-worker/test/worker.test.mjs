import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest } from '../src/index.mjs';

const origin = 'https://pengustream.com';

function makeRequest(options = {}) {
    const headers = new Headers({
        Origin: options.origin || origin,
        'CF-Connecting-IP': options.ip || '192.0.2.10'
    });
    return new Request(options.url || 'https://worker.example/turn-credentials', {
        method: options.method || 'GET',
        headers
    });
}

function makeEnv(limitSuccess = true) {
    return {
        TURN_KEY_ID: 'test-turn-key-id',
        TURN_KEY_API_TOKEN: 'test-turn-key-secret',
        RATE_LIMITER: {
            async limit() {
                return { success: limitSuccess };
            }
        }
    };
}

test('returns short-lived TURN servers for the PenguStream origin', async function () {
    let upstreamRequest;
    const response = await handleRequest(makeRequest(), makeEnv(), async function (url, options) {
        upstreamRequest = { url, options };
        return new Response(JSON.stringify({
            iceServers: [
                { urls: ['stun:stun.cloudflare.com:3478'] },
                {
                    urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
                    username: 'temporary-user',
                    credential: 'temporary-password'
                }
            ]
        }), { status: 201 });
    });
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(data.ttl, 21600);
    assert.equal(data.iceServers.length, 2);
    assert.equal(upstreamRequest.options.method, 'POST');
    assert.equal(upstreamRequest.options.headers.Authorization, 'Bearer test-turn-key-secret');
    assert.deepEqual(JSON.parse(upstreamRequest.options.body), { ttl: 21600 });
    assert.equal(JSON.stringify(data).includes('test-turn-key-secret'), false);
});

test('rejects origins outside PenguStream and local development', async function () {
    let calledUpstream = false;
    const response = await handleRequest(
        makeRequest({ origin: 'https://attacker.example' }),
        makeEnv(),
        async function () {
            calledUpstream = true;
            return new Response('{}');
        }
    );

    assert.equal(response.status, 403);
    assert.equal(calledUpstream, false);
});

test('does not call Cloudflare after the client rate limit is reached', async function () {
    let calledUpstream = false;
    const response = await handleRequest(makeRequest(), makeEnv(false), async function () {
        calledUpstream = true;
        return new Response('{}');
    });

    assert.equal(response.status, 429);
    assert.equal(calledUpstream, false);
});

test('returns a generic error when Cloudflare rejects the credentials request', async function () {
    const response = await handleRequest(makeRequest(), makeEnv(), async function () {
        return new Response('sensitive provider details', { status: 401 });
    });
    const body = await response.text();

    assert.equal(response.status, 502);
    assert.equal(body.includes('sensitive provider details'), false);
    assert.equal(body.includes('test-turn-key-secret'), false);
});
