import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { normalizeIceServers } from '../api/turn.js';

const keep = setInterval(() => {}, 1000);
test.after(() => clearInterval(keep));

const res = () => ({
  headers: {},
  setHeader(k, v) { this.headers[k] = v; },
  status(c) { this.code = c; return this; },
  json(o) { this.body = o; return this; },
});
const req = (headers = { 'sec-fetch-site': 'same-origin' }) => ({ method: 'GET', headers });

const CF_REPLY = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
    {
      urls: [
        'turn:turn.cloudflare.com:3478?transport=udp',
        'turn:turn.cloudflare.com:53?transport=udp',
        'turn:turn.cloudflare.com:3478?transport=tcp',
        'turns:turn.cloudflare.com:5349?transport=tcp',
        'turns:turn.cloudflare.com:443?transport=tcp',
      ],
      username: 'u',
      credential: 'c',
    },
  ],
};

test('port 53 URLs are dropped', () => {
  const out = normalizeIceServers(CF_REPLY.iceServers);
  assert.ok(out.every((s) => s.urls.every((u) => !/:53(\?|$)/.test(u))));
  assert.equal(out[1].urls.length, 4);
  assert.equal(out[1].username, 'u');
});

test('no env -> STUN only, relay false', async () => {
  delete process.env.CLOUDFLARE_TURN_KEY_ID;
  delete process.env.TURN_URLS;
  const r = res();
  await handler(req(), r);
  assert.equal(r.code, 200);
  assert.equal(r.body.relay, false);
  assert.equal(r.body.configured, false);
});

test('cloudflare credentials are fetched, filtered and cached', async () => {
  process.env.CLOUDFLARE_TURN_KEY_ID = 'kid';
  process.env.CLOUDFLARE_TURN_API_TOKEN = 'tok';
  let calls = 0;
  globalThis.fetch = async (url, opts) => {
    calls++;
    assert.match(url, /\/v1\/turn\/keys\/kid\/credentials\/generate-ice-servers$/);
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    assert.equal(JSON.parse(opts.body).ttl, 86400);
    return new Response(JSON.stringify(CF_REPLY), { status: 201 });
  };
  const r1 = res();
  await handler(req(), r1);
  assert.equal(r1.body.relay, true);
  assert.ok(r1.body.iceServers.some((s) => s.username === 'u'));
  assert.ok(r1.body.iceServers.every((s) => s.urls.every((u) => !/:53(\?|$)/.test(u))));
  assert.ok(r1.body.iceServers.some((s) => s.urls.includes('turns:turn.cloudflare.com:443?transport=tcp')));
  const r2 = res();
  await handler(req(), r2);
  assert.equal(calls, 1); // cached
});

test('other sites are refused', async () => {
  const r = res();
  await handler(req({ 'sec-fetch-site': 'cross-site' }), r);
  assert.equal(r.code, 403);
});
