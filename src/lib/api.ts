/**
 * ThermaShield 360 Centralized API Configuration & Fetch Client
 *
 * Designed for Cloudflare Pages (Frontend) + Render Free Web Service (Backend).
 * Supports automatic relative /api/* redirection to VITE_API_BASE_URL.
 */

export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
  ''
).replace(/\/$/, '');

/**
 * Resolves an API path to the canonical URL.
 * In same-origin deployment, '/api/weather/current' -> '/api/weather/current'
 * In Cloudflare Pages deployment, '/api/weather/current' -> 'https://thermashield360.onrender.com/api/weather/current'
 */
export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!API_BASE_URL) {
    return cleanPath;
  }
  return `${API_BASE_URL}${cleanPath}`;
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

function isApiPath(path: string): boolean {
  return path.startsWith('/api/') || path === '/api' || path.startsWith('/health');
}

function isApiRoute(urlOrPath: string): boolean {
  if (urlOrPath.startsWith('/api/') || urlOrPath === '/api') {
    return true;
  }
  try {
    const parsed = new URL(urlOrPath, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return parsed.pathname.startsWith('/api/') || parsed.pathname === '/api';
  } catch {
    return false;
  }
}

function assertNotHtmlApiFallback(response: Response, requestTarget: string): Response {
  const contentType = response.headers.get('content-type') || '';
  if (response.ok && isApiRoute(requestTarget) && contentType.toLowerCase().includes('text/html')) {
    throw new Error(
      `API request to "${requestTarget}" received HTML instead of JSON. Configure VITE_API_BASE_URL to point to the backend server for split Cloudflare Pages + Render deployments.`
    );
  }
  return response;
}

function rewriteFetchTarget(input: RequestInfo | URL): { input: RequestInfo | URL; target: string } {
  if (typeof input === 'string') {
    if (API_BASE_URL && isApiPath(input)) {
      const rewritten = `${API_BASE_URL}${input}`;
      return { input: rewritten, target: rewritten };
    }
    return { input, target: input };
  }

  if (typeof URL !== 'undefined' && input instanceof URL) {
    if (
      API_BASE_URL &&
      typeof window !== 'undefined' &&
      input.origin === window.location.origin &&
      isApiPath(input.pathname)
    ) {
      const rewritten = new URL(`${API_BASE_URL}${input.pathname}${input.search}${input.hash}`);
      return { input: rewritten, target: rewritten.toString() };
    }
    return { input, target: input.toString() };
  }

  if (typeof Request !== 'undefined' && input instanceof Request) {
    try {
      const parsed = new URL(input.url);
      if (
        API_BASE_URL &&
        typeof window !== 'undefined' &&
        parsed.origin === window.location.origin &&
        isApiPath(parsed.pathname)
      ) {
        const rewrittenUrl = `${API_BASE_URL}${parsed.pathname}${parsed.search}${parsed.hash}`;
        return { input: new Request(rewrittenUrl, input), target: rewrittenUrl };
      }
      return { input, target: input.url };
    } catch {
      return { input, target: input.url };
    }
  }

  return { input, target: '' };
}

/**
 * Resilient API fetch wrapper with configurable timeout (default 60s for Render free cold starts)
 */
export async function apiFetch(path: string, options: ApiFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 60000, ...fetchOptions } = options;
  const url = getApiUrl(path);

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: fetchOptions.signal || controller.signal,
    });
    return assertNotHtmlApiFallback(response, url);
  } finally {
    clearTimeout(id);
  }
}

// Global browser fetch interceptor:
// Ensures any relative '/api/*' or '/health' call (string, URL, or Request) automatically
// routes to VITE_API_BASE_URL when deployed to Cloudflare Pages, and fails loudly if an
// '/api/*' call returns HTML (SPA fallback) instead of JSON.
if (typeof window !== 'undefined' && window.fetch) {
  const nativeFetch = window.fetch;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const { input: rewrittenInput, target } = rewriteFetchTarget(input);
    const response = await nativeFetch.call(this, rewrittenInput, init);
    return assertNotHtmlApiFallback(response, target);
  };
}
