// GET /api/turn -> { iceServers, relay }
//
// Phones and the host normally connect to each other directly (WebRTC). Many Wi-Fi
// networks block that (guest / mesh / ISP routers, "AP isolation", no hairpin NAT),
// so we also hand out a TURN relay. When the direct path fails, traffic goes through
// the relay instead. The game sends only a few KB per night, so the free tier is plenty.
//
// Option A (recommended): Cloudflare Realtime TURN — set
//   CLOUDFLARE_TURN_KEY_ID      the "Turn Token ID"
//   CLOUDFLARE_TURN_API_TOKEN   the "API Token" for that key
// Option B: any other TURN provider with static credentials — set
//   TURN_URLS        comma-separated, e.g. turn:a.example.com:3478,turns:a.example.com:443?transport=tcp
//   TURN_USERNAME
//   TURN_CREDENTIAL

const STUN = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

const TTL_SECONDS = 24 * 60 * 60; // credentials live a day
const REUSE_MS = 6 * 60 * 60 * 1000; // hand the same credentials out for up to 6 hours
let cache = null; // { iceServers, at }

// Browsers block port 53, and those URLs only make ICE slower (Cloudflare recommends dropping them).
function dropPort53(urls) {
  return urls.filter((u) => !/:53(\?|$)/.test(u));
}

export function normalizeIceServers(raw) {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list
    .map((s) => {
      const urls = dropPort53(Array.isArray(s.urls) ? s.urls : [s.urls].filter(Boolean));
      if (!urls.length) return null;
      const out = { urls };
      if (s.username) out.username = s.username;
      if (s.credential) out.credential = s.credential;
      return out;
    })
    .filter(Boolean);
}

async function cloudflareServers() {
  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const token = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (!keyId || !token) return null;
  if (cache && Date.now() - cache.at < REUSE_MS) return cache.iceServers;
  const r = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!r.ok) throw new Error(`Cloudflare TURN ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const iceServers = normalizeIceServers(j.iceServers);
  if (!iceServers.some((s) => s.username)) throw new Error('Cloudflare returned no TURN credentials');
  cache = { iceServers, at: Date.now() };
  return iceServers;
}

function staticServers() {
  const urls = (process.env.TURN_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return null;
  return normalizeIceServers([{ urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL }]);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
  // Light abuse check: browsers say where the request came from; other sites' pages get nothing.
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).json({ error: 'forbidden' });

  res.setHeader('Cache-Control', 'no-store');
  let relayServers = null;
  let error = null;
  try {
    relayServers = (await cloudflareServers()) || staticServers();
  } catch (err) {
    console.error('turn error', err.message);
    error = 'relay unavailable';
    relayServers = staticServers();
  }
  const relay = !!(relayServers && relayServers.some((s) => s.urls.some((u) => /^turns?:/.test(u))));
  return res.status(200).json({
    iceServers: relay ? [...STUN, ...relayServers] : STUN,
    relay,
    configured: Boolean(process.env.CLOUDFLARE_TURN_KEY_ID || process.env.TURN_URLS),
    error,
  });
}
