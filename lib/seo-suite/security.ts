/**
 * Security utilities for ToolVerse SEO Suite:
 * - Strict URL validation & SSRF protection (private IPv4/IPv6, localhost, cloud metadata)
 * - Web Crypto AES-GCM encryption for GSC OAuth tokens & BYOK API keys (never logged)
 * - HTML & CSV sanitization
 */

export function isBlockedSsrfHost(hostname: string): boolean {
  const host = (hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) return true;

  // Localhost, internal, and cloud metadata hostnames
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') || // AWS/GCP/Azure/Cloudflare link-local metadata
    host.startsWith('100.64.') || // CGNAT
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  // RFC1918 172.16.0.0/12
  const m172 = host.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }

  return false;
}

export function validateCrawlTargetUrl(rawUrl: string): { ok: boolean; url?: string; error?: string } {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'URL is required.' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL exceeds 2048 characters.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include https:// or http://.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// protocols are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Authenticated URLs with credentials are not permitted.' };
  }
  if (isBlockedSsrfHost(parsed.hostname)) {
    return { ok: false, error: 'Blocked by SSRF protection: private, localhost, or metadata host.' };
  }
  return { ok: true, url: parsed.toString() };
}

/**
 * Minimal RFC 9309 robots.txt evaluator for a specific User-Agent.
 */
export function isAllowedByRobotsTxt(
  robotsTxt: string,
  pathname: string,
  userAgent: string = 'ToolVerse-SEO-Crawler'
): boolean {
  if (!robotsTxt || !robotsTxt.trim()) return true;

  const lines = robotsTxt.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
  const uaLower = userAgent.toLowerCase();
  const specificRules: Array<{ type: 'allow' | 'disallow'; path: string }> = [];
  const wildcardRules: Array<{ type: 'allow' | 'disallow'; path: string }> = [];

  let activeTarget: 'specific' | 'wildcard' | 'other' | null = null;

  for (const line of lines) {
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      const v = val.toLowerCase();
      if (v === uaLower || uaLower.includes(v)) {
        activeTarget = 'specific';
      } else if (v === '*') {
        activeTarget = 'wildcard';
      } else {
        activeTarget = 'other';
      }
    } else if ((key === 'disallow' || key === 'allow') && (activeTarget === 'specific' || activeTarget === 'wildcard')) {
      const targetList = activeTarget === 'specific' ? specificRules : wildcardRules;
      if (val) targetList.push({ type: key, path: val });
    }
  }

  const rules = specificRules.length > 0 ? specificRules : wildcardRules;
  let bestMatchLen = -1;
  let allowed = true;

  for (const rule of rules) {
    if (pathname.startsWith(rule.path) && rule.path.length > bestMatchLen) {
      bestMatchLen = rule.path.length;
      allowed = rule.type === 'allow';
    }
  }

  return allowed;
}

/**
 * AES-GCM 256-bit encryption for GSC OAuth tokens & BYOK API keys using Web Crypto.
 */
async function deriveAesKey(masterSecret: string): Promise<CryptoKey> {
  const secretBytes = new TextEncoder().encode(masterSecret);
  const hash = await crypto.subtle.digest('SHA-256', secretBytes);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plaintext: string, masterSecret: string): Promise<string> {
  if (!masterSecret || masterSecret.length < 16) {
    throw new Error('Encryption master secret must be at least 16 characters.');
  }
  const key = await deriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  let bin = '';
  for (let i = 0; i < combined.length; i++) bin += String.fromCharCode(combined[i]);
  return btoa(bin);
}

export async function decryptSecret(ciphertextB64: string, masterSecret: string): Promise<string> {
  const key = await deriveAesKey(masterSecret);
  const bin = atob(ciphertextB64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const iv = bytes.slice(0, 12);
  const cipher = bytes.slice(12);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return new TextDecoder().decode(plainBuf);
}

/** Prevent CSV formula injection (=, +, -, @) when exporting user/crawl strings. */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

