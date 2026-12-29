/**
 * SolScavenger Ad Conversion & UTM Attribution Tracker
 *
 * Captures X / Twitter Click ID (`twclid`), `utm_*` parameters, and `ref` on load,
 * initializes the X Ads Universal Website Tag (`twq`) when VITE_X_PIXEL_ID is set,
 * and sends funnel conversion events without using invasive third-party trackers.
 */

const ATTR_STORAGE_KEY = 'solscavenger_attribution';
const TRACKED_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'twclid',
  'ref'
];

let pixelInitialized = false;
let capiSessionSent = false;

function sendServerCapiEvent(eventType, extra = {}) {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  try {
    const attribution = getAttributionParams();
    const body = {
      event_type: eventType,
      event_source_url: window.location.href,
      ...(attribution.twclid ? { twclid: attribution.twclid } : {}),
      ...extra
    };
    fetch('/api/x-capi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true
    }).catch(() => {});
  } catch {
    // non-blocking
  }
}

export function trackServerEvent(eventType, extra = {}) {
  sendServerCapiEvent(eventType, extra);
}

export function captureAttribution() {
  if (typeof window === 'undefined') return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const incoming = {};
    for (const key of TRACKED_PARAMS) {
      const val = params.get(key);
      if (val && val.trim()) {
        incoming[key] = val.trim().slice(0, 128);
      }
    }

    let stored = {};
    try {
      const raw = localStorage.getItem(ATTR_STORAGE_KEY);
      if (raw) stored = JSON.parse(raw) || {};
    } catch {
      stored = {};
    }

    if (Object.keys(incoming).length > 0) {
      const merged = {
        ...stored,
        ...incoming,
        first_seen_at: stored.first_seen_at || new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
        landing_path: stored.landing_path || (window.location.pathname + window.location.search)
      };
      try {
        localStorage.setItem(ATTR_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota failures
      }
      return merged;
    }

    return stored;
  } catch {
    return {};
  }
}

export function getAttributionParams() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ATTR_STORAGE_KEY);
    return raw ? (JSON.parse(raw) || {}) : {};
  } catch {
    return {};
  }
}

export function initAdTracking(pixelIdOverride) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const attr = captureAttribution();

  if (!capiSessionSent) {
    capiSessionSent = true;
    sendServerCapiEvent('site_visit');
    if (attr?.twclid || attr?.utm_source === 'x') {
      sendServerCapiEvent('landing_page_view');
    }
  }

  const pixelId = (
    pixelIdOverride ||
    import.meta.env.VITE_X_PIXEL_ID ||
    window.__SOLSCAVENGER_X_PIXEL_ID__ ||
    'rhafq'
  ).trim();

  if (!pixelId || pixelInitialized) return;
  pixelInitialized = true;

  try {
    if (window.twq && window.__SOLSCAVENGER_X_PIXEL_BOOTED__) {
      return;
    }
    if (!window.twq) {
      const twqFn = function (...args) {
        if (twqFn.exe) twqFn.exe(...args);
        else twqFn.queue.push(args);
      };
      twqFn.version = '1.1';
      twqFn.queue = [];
      window.twq = twqFn;

      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://static.ads-twitter.com/uwt.js';
      const firstScript = document.getElementsByTagName('script')[0];
      if (firstScript?.parentNode) {
        firstScript.parentNode.insertBefore(script, firstScript);
      } else {
        document.head.appendChild(script);
      }
    }

    window.twq('config', pixelId);
  } catch (err) {
    console.warn('[Analytics] Could not initialize X Pixel:', err?.message || err);
  }
}

/**
 * Fires a conversion event to X Ads Pixel (if configured) and logs attribution locally.
 * Supported standard/custom funnel events:
 * - WalletAudit
 * - WalletConnect
 * - ReclaimSuccess
 * - BurnSuccess
 * - DustSweepSuccess
 * - MassSendSuccess
 * - ShareCardClick
 */
export function trackAdEvent(eventName, params = {}) {
  if (typeof window === 'undefined') return;
  try {
    const attribution = getAttributionParams();
    const payload = {
      ...params,
      ...(attribution.utm_source ? { utm_source: attribution.utm_source } : {}),
      ...(attribution.utm_campaign ? { utm_campaign: attribution.utm_campaign } : {})
    };

    if (typeof window.twq === 'function') {
      const customEventMap = {
        WalletAudit: import.meta.env.VITE_X_EVENT_AUDIT,
        WalletConnect: import.meta.env.VITE_X_EVENT_CONNECT,
        ReclaimSuccess: import.meta.env.VITE_X_EVENT_RECLAIM,
        BurnSuccess: import.meta.env.VITE_X_EVENT_BURN,
        DustSweepSuccess: import.meta.env.VITE_X_EVENT_DUST,
        MassSendSuccess: import.meta.env.VITE_X_EVENT_SEND,
        ShareCardClick: import.meta.env.VITE_X_EVENT_SHARE
      };
      const eventId = customEventMap[eventName];
      if (eventId && String(eventId).trim()) {
        window.twq('event', String(eventId).trim(), payload);
      } else {
        window.twq('track', eventName, payload);
      }
    }
  } catch {
    // non-blocking
  }
}
