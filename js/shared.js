// Shared bits for host + phone.

// Every room becomes a PeerJS id: PEER_PREFIX + room code.
// Change the prefix if you fork this so your rooms never collide with someone else's.
export const PEER_PREFIX = 'krillion-puffer-party-v1-';

const BASE_ICE = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

// Fetches ICE servers (STUN + TURN relay, if configured) from /api/turn once per page.
// Never fails: without the API you still get STUN, i.e. direct connections only.
let netInfoPromise = null;
export function loadNetInfo() {
  if (!netInfoPromise) {
    netInfoPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 4000);
        const r = await fetch('api/turn', { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
        const j = await r.json();
        if (Array.isArray(j.iceServers) && j.iceServers.length) {
          return { iceServers: j.iceServers, relay: !!j.relay, configured: !!j.configured, error: j.error || null };
        }
      } catch { /* static hosting or offline: fall through */ }
      return { iceServers: BASE_ICE, relay: false, configured: false, error: null };
    })();
  }
  return netInfoPromise;
}

// forceRelay: only use the TURN relay (skips direct paths that a picky Wi-Fi would block).
// Also available as ?relay=1 in the URL for troubleshooting.
export async function peerOptions({ forceRelay = false } = {}) {
  const info = await loadNetInfo();
  const wantRelay = (forceRelay || new URLSearchParams(location.search).get('relay') === '1') && info.relay;
  return {
    debug: 1,
    config: {
      iceServers: info.iceServers,
      iceTransportPolicy: wantRelay ? 'relay' : 'all',
    },
  };
}

// Which path a live connection took: 'relay' (through TURN) or 'direct'. null if unknown.
export async function connectionRoute(dataConnection) {
  try {
    const pc = dataConnection && dataConnection.peerConnection;
    if (!pc || !pc.getStats) return null;
    const stats = await pc.getStats();
    let pair = null;
    stats.forEach((r) => {
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId) || pair;
    });
    if (!pair) {
      stats.forEach((r) => {
        if (!pair && r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r;
      });
    }
    if (!pair) return null;
    const local = stats.get(pair.localCandidateId);
    const remote = stats.get(pair.remoteCandidateId);
    return (local && local.candidateType === 'relay') || (remote && remote.candidateType === 'relay') ? 'relay' : 'direct';
  } catch {
    return null;
  }
}

export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(len = 4) {
  let s = '';
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  for (const n of buf) s += ROOM_ALPHABET[n % ROOM_ALPHABET.length];
  return s;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Only touch the DOM when markup actually changed (keeps CSS animations from restarting).
const lastHTML = new WeakMap();
export function setHTML(el, html) {
  if (!el) return;
  if (lastHTML.get(el) === html) return;
  lastHTML.set(el, html);
  el.innerHTML = html;
}

export function strikePips(p, max) {
  let s = '';
  for (let i = 0; i < max; i++) s += `<i class="${i < p.strikes ? 'on' : ''}"></i>`;
  return `<span class="pips">${s}</span>`;
}

let wakeLock = null;
export async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* not supported or denied */ }
}
