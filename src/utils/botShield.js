/**
 * SOLSCAVENGER - Bot Shield & Anti-Automation Guard
 *
 * Protects against automated scrapers, headless bots, and high-frequency
 * RPC flooding scripts in production environments.
 */

// Known headless / automated browser signals
export function isAutomatedBot() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  // 1. Check for webdriver flag (Selenium, Puppeteer, Playwright)
  if (navigator.webdriver) {
    return true;
  }

  // 2. Check for legacy automated driver global properties
  if (
    window._phantom ||
    window.__nightmare ||
    window.callPhantom ||
    window.__selenium_unwrapped ||
    window.__webdriver_evaluate ||
    window.__webdriver_script_fn ||
    window.document.$cdc_asdjflasutopfhvcZLmcfl_
  ) {
    return true;
  }

  // 3. Headless Chrome detection via User-Agent or Chrome object absence
  const ua = (navigator.userAgent || '').toLowerCase();
  if (
    ua.includes('headlesschrome') ||
    ua.includes('phantomjs') ||
    ua.includes('puppeteer') ||
    ua.includes('playwright') ||
    ua.includes('selenium')
  ) {
    return true;
  }

  // 4. Abnormal screen dimensions typical of CLI headless scrapers
  if (
    typeof window.screen !== 'undefined' &&
    window.screen.width === 0 &&
    window.screen.height === 0
  ) {
    return true;
  }

  return false;
}

// Client-side rate limiter to prevent automated flood on Solana RPC endpoints
class ActionRateLimiter {
  constructor() {
    this.history = new Map();
    this.minCooldownMs = 1500; // Minimum 1.5s between rapid user clicks
    this.maxPerMinute = 12;    // Maximum 12 RPC scans per 60 seconds
  }

  canExecute(actionKey = 'scan') {
    if (isAutomatedBot()) {
      console.warn(`[BotShield] Blocked automated bot request for "${actionKey}".`);
      return false;
    }

    const now = Date.now();
    const timestamps = this.history.get(actionKey) || [];

    // Filter to last 60 seconds
    const recent = timestamps.filter(t => now - t < 60000);

    // Check minimum cooldown from last execution
    if (recent.length > 0 && now - recent[recent.length - 1] < this.minCooldownMs) {
      console.warn(`[BotShield] Throttled rapid request for "${actionKey}". Please wait a moment.`);
      return false;
    }

    // Check max requests per minute
    if (recent.length >= this.maxPerMinute) {
      console.warn(`[BotShield] Rate limit exceeded for "${actionKey}" (${recent.length}/${this.maxPerMinute} per min).`);
      return false;
    }

    recent.push(now);
    this.history.set(actionKey, recent);
    return true;
  }
}

export const botShield = new ActionRateLimiter();
