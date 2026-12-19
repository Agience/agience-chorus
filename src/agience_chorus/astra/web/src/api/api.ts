// api/api.ts
import axios from 'axios';
import { getRuntimeConfig } from '../config/runtime';
import { crystalAudience, narrowedFor } from '../auth/narrowed';
import { mantleTokenFor } from '../auth/mantleToken';
import { dueForRenewal, renewPersonToken } from '../auth/personToken';
import { rememberSessionEnd, SESSION_ENDED } from '../auth/sessionEnd';

// Base URLs. Origin owns identity; Mantle owns artifacts. A single axios
// instance is kept, and the request interceptor below rewrites baseURL to
// ORIGIN_URI for /auth/* calls — except /auth/authorizer/*, which stays on
// Mantle.
const MANTLE_URI = getRuntimeConfig().mantleUri || 'http://localhost:8082';
const ORIGIN_URI = getRuntimeConfig().originUri;
const CRYSTAL_URI = getRuntimeConfig().crystalUri;

/** How long the page waits for a read before it stops: no indefinite hang on a lost server. */
export const READ_TIMEOUT_MS = 10000;
/** How long it waits for a write, which waits on the authority's co-signature too. A call's own
 *  `timeout` other than the read's wins. A write that still outlasts it may yet be made
 *  (`isTimeout`). */
export const WRITE_TIMEOUT_MS = 30000;

/** Whether a call failed because the page stopped waiting, not because the server answered: a
 *  write it sent may have been made all the same. */
export function isTimeout(err: unknown): boolean {
  const e = err as { code?: unknown; response?: unknown } | null;
  return !!e && typeof e === 'object' && !e.response
    && (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT');
}

const api = axios.create({
  baseURL: MANTLE_URI,
  timeout: READ_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Name the service a call goes to, for surfaces where the path cannot. Origin
// and Mantle both serve `/system/*` — Origin the settings half, Mantle the
// users/issuers/seed half — so the prefix identifies the surface and not the
// service answering it. A call on such a surface passes one of these as its
// request config, and that is the only thing that decides where it lands: no
// rule below may match `/system`.
export const onOrigin = { baseURL: ORIGIN_URI };
export const onMantle = { baseURL: MANTLE_URI };

/**
 * Resolve a Mantle-relative path a response handed us into a URL the browser can fetch.
 *
 * ⚠ FOR URLS THAT DO NOT GO THROUGH THIS AXIOS INSTANCE. A path like `/artifacts/{id}/content`,
 * returned by `upload-initiate`, is relative to MANTLE — but `XMLHttpRequest` and `fetch` resolve
 * it against the PAGE's origin, where no proxy rule matches and the SPA fallback answers
 * `index.html` at 200. An upload would report success and store nothing.
 */
export function mantleUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${MANTLE_URI.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

// Path-derived routing, valid only for prefixes ONE service owns end to end.
// Adding a prefix here that both services serve reintroduces the guess that
// `onOrigin` / `onMantle` exist to remove.
function isOriginAuthPath(url: string): boolean {
  // /auth/* — owned by Origin except `/auth/authorizer/*` which stays Mantle-side.
  if (url.startsWith('/auth/')) {
    if (url.startsWith('/auth/authorizer/')) return false;
    return true;
  }
  // /api-keys/* and /grants/* — sovereign authorization: Mantle owns grants + API
  // keys in its own store (see mantle/services/grant_store.py). These are served by
  // Mantle (the axios default baseURL), not Origin. Origin stays identity-only.
  // /server-credentials/* CRUD stays on Origin. The lone JWK PUT endpoint is
  // Mantle-side but isn't called from the browser, only from server-side startup.
  if (url.startsWith('/server-credentials') || url === '/server-credentials') return true;
  // /setup/* — Origin owns the setup wizard.
  if (url.startsWith('/setup') || url === '/setup') return true;
  return false;
}

// The content-type catalogue is Crystal's, because the REGISTRY is Crystal's: personas publish
// what they own through `POST /register` (see `crystal/type_registry.py`), and `/types/all` is the
// bulk read of exactly that cache. Mantle carries a `types_service` of its own whose runtime
// registry nothing populates, so a call routed there answers `{types: []}` for every node.
// `/marks` too: how artifacts listed under one name are told apart is declared by their type.
function isCrystalTypePath(url: string): boolean {
  return url === '/types/all' || url.startsWith('/types/') || url.startsWith('/marks?');
}

// The personas are reached by name through Crystal, which holds the only name -> endpoint map
// (`crystal/personas.py`): their tools, resources and `ui://` views.
function isCrystalPersonaPath(url: string): boolean {
  return url === '/personas' || url.startsWith('/personas/');
}

function isCrystalOpPath(url: string): boolean {
  // Content-type operations dispatch through Crystal, the gateway
  // (`POST /artifacts/{id}/op/{name}`). Mantle does not mount the op surface,
  // so these calls go to Crystal (:8085); Crystal forwards the caller's token
  // and Mantle/personas enforce keyed access. Raw CRUD, search and events
  // stay on Mantle. `/create` (a type's own create, such as the person's
  // recents), `/crystals/*` (a crystal's junction check), `/resolve/*` and `/embed` are
  // Crystal-only too.
  return url === '/create' || url.startsWith('/crystals/') || /\/artifacts\/[^/]+\/op\//.test(url);
}

// Route each call to its owning plane: Origin (auth/identity), Crystal (op
// dispatch), else Mantle (the axios instance default). A call that named its
// service through `onOrigin` / `onMantle` arrives with that baseURL already
// merged in and matches no rule here, so it keeps it.
api.interceptors.request.use(async config => {
  const url = config.url || '';
  const method = String(config.method || 'get').toLowerCase();
  if (method !== 'get' && method !== 'head' && config.timeout === READ_TIMEOUT_MS) {
    config.timeout = WRITE_TIMEOUT_MS;
  }
  const toCrystal = !isOriginAuthPath(url) &&
    (isCrystalOpPath(url) || isCrystalTypePath(url) || isCrystalPersonaPath(url));
  if (isOriginAuthPath(url)) {
    config.baseURL = ORIGIN_URI;
  } else if (toCrystal) {
    config.baseURL = CRYSTAL_URI;
  }
  let token = localStorage.getItem('access_token');
  // The person's own token, renewed in their Origin session shortly before it expires.
  if (token && dueForRenewal(token)) token = (await renewPersonToken(ORIGIN_URI)) ?? token;
  if (token && config.headers) {
    // The person's own token goes to Origin's own routes alone. Crystal and the personas get a
    // delegation narrowed to the persona called, or to Crystal (review 11, H3); Mantle gets the
    // token Origin addresses to it (review 23, H1). Both are issued in the person's Origin session.
    const toOrigin = (config.baseURL || '') === ORIGIN_URI;
    const bearer = toCrystal ? await narrowedFor(token, crystalAudience(url), ORIGIN_URI)
      : toOrigin ? token : await mantleTokenFor(token, ORIGIN_URI);
    config.headers.Authorization = `Bearer ${bearer}`;
  }
  return config;
});

// ⛔ A 200 CARRYING HTML IS A ROUTING FAILURE, AND IT IS THE QUIETEST ONE THERE IS.
// Every host that serves this app ends in an SPA fallback — `try_files {path} /index.html` in
// `_fleet/conf.d/my.agience.ai.caddy`, the equivalent in the dev server — so a request to a path
// with no proxy rule does not 404. It returns `index.html` at 200. Axios then fails to parse it,
// leaves `data` as a string, and the caller reads `undefined` off it.
//
// ⚠ THAT TURNS A DEAD ENDPOINT INTO AN EMPTY RESULT, WHICH NO ERROR PATH EVER SEES. Measured
// 2026-09-13: `GET /types/all` is served by no service, and `ContentTypesProvider` — which has a
// `.catch` written to log and fall back to the build-time primitives — logged nothing at all, on
// either the dev server or a deployed host. Its response was a 200, so the catch was unreachable
// and 39 persona-owned type definitions silently did not load.
//
// Nothing on this instance expects HTML: artifact bytes are fetched through `/content-url`, and
// MCP blobs arrive base64-encoded inside JSON. So this is unambiguous, and it fails loudly.
type JsonResponse = {
  data: unknown;
  status: number;
  headers?: Record<string, unknown>;
  config?: { baseURL?: string; url?: string };
};

// ⚠ STRUCTURAL, NOT `AxiosResponse`. The deprecated `@types/axios` stub in `dependencies`
// shadows axios's own typings, so that name does not resolve here.
function refuseHtml<T extends JsonResponse>(response: T): T {
  const contentType = String(response.headers?.['content-type'] ?? '');
  const looksLikeMarkup =
    typeof response.data === 'string' && /^\s*<(?:!doctype|html)\b/i.test(response.data);
  if (contentType.includes('text/html') || looksLikeMarkup) {
    // Join the way axios does, so the message names the URL that was actually requested
    // rather than a doubled slash nobody can grep for.
    const base = (response.config?.baseURL ?? '').replace(/\/+$/, '');
    const where = `${base}/${(response.config?.url ?? '').replace(/^\/+/, '')}`;
    throw new Error(
      `${where} returned HTML, not JSON — no service routes this path, and an SPA fallback ` +
        `answered it at ${response.status}.`,
    );
  }
  return response;
}

// On 401, renew the person's token in their Origin session and send the call again, once; when the
// session cannot renew it, clear the token and send the person to sign in.
api.interceptors.response.use(
  response => {
    refuseHtml(response);
    return response;
  },
  async error => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && !originalRequest._retry) {
      // Don't intercept 401s from auth endpoints — let the Login page handle them.
      const url = originalRequest?.url || '';
      const isAuthEndpoint =
        url.startsWith('/auth/password/') ||
        url.startsWith('/auth/otp/') ||
        url.startsWith('/auth/passkey/') ||
        // Confirming an email with a mistyped password answers 401; the verify page says so.
        url.startsWith('/auth/email/');
      if (!isAuthEndpoint) {
        originalRequest._retry = true;
        if (await renewPersonToken(ORIGIN_URI)) return api(originalRequest);
        localStorage.removeItem('access_token');
        // The page (the open artifact is in its path) and the refused edit are kept for the sign-in
        // that follows (auth/sessionEnd), and the sign-in page says the session ended.
        rememberSessionEnd(`${window.location.pathname}${window.location.search}`, {
          method: String(originalRequest?.method || 'get'),
          url,
          data: originalRequest?.data,
        });
        // The app's root, signed out, routes to the sign-in page in the app (`LoginProtected`).
        // A full load of `/login` reaches Origin's own page instead, where it is Origin's host.
        window.location.href = `/?reason=${SESSION_ENDED}`;
      }
    }
    // On 402 (Payment Required), dispatch upgrade prompt event
    if (error.response?.status === 402) {
      const reason = error.response.headers?.['x-upgrade-reason'] || 'limit_reached';
      const detail = error.response.data?.detail;
      window.dispatchEvent(
        new CustomEvent('agience:upgrade-prompt', {
          detail: {
            reason,
            code: typeof detail === 'object' ? detail?.code : undefined,
            limit: typeof detail === 'object' ? detail?.limit : undefined,
            used: typeof detail === 'object' ? detail?.used : undefined,
          },
        }),
      );
    }
    return Promise.reject(error);
  }
);

// Typed helpers using simple config type
export async function get<T>(
  url: string,
  config?: Record<string, unknown>
): Promise<T> {
  const res = await api.get<T>(url, config);
  return res.data;
}

/** Rows per page a list asks for: well under the server's ceiling (1000), well over its default. */
export const LIST_PAGE = 500;
/** Pages a list follows before it stops: a bound on one listing, never a silent one in practice. */
export const LIST_MAX_PAGES = 40;

/**
 * A LIST endpoint's rows, every page of them.
 *
 * `/artifacts/visible`, `/children` and `/batch` return
 * `{ items, total, has_more }` since 2026-08-25 (P-6/P-7). The bare array is still accepted so a
 * browser pointed at an older node keeps working, and so does a mixed fleet mid-rollout.
 *
 * `has_more` is followed: 2026-11-13, production, a Backlog of 102 listed exactly its first 100
 * and the rest read as "not there". The server's `offset` counts every member and its pages hold the
 * readable ones, so a row can come round twice where some members are not the caller's: rows are
 * kept once by id, and a page that adds nothing new ends the listing.
 */
export async function getList<T>(
  url: string,
  config?: Record<string, unknown>
): Promise<T[]> {
  const params = ((config?.params as Record<string, unknown>) ?? {});
  const limit = Number(params.limit ?? LIST_PAGE);
  const ask = (offset: number) =>
    get<T[] | { items?: T[]; has_more?: boolean }>(url, {
      ...(config ?? {}), params: { ...params, limit, ...(offset ? { offset } : {}) },
    });
  let body = await ask(Number(params.offset ?? 0));
  if (Array.isArray(body)) return body;
  const rows: T[] = [...(body?.items ?? [])];
  const seen = new Set(rows.map((r) => String((r as { id?: unknown })?.id ?? '')));
  let offset = Number(params.offset ?? 0) + rows.length;
  for (let page = 1; body?.has_more && page < LIST_MAX_PAGES; page++) {
    body = await ask(offset);
    if (Array.isArray(body)) break;
    const more = (body?.items ?? []).filter((r) => {
      const id = String((r as { id?: unknown })?.id ?? '');
      if (id && seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (!more.length) break;
    rows.push(...more);
    offset += (body?.items ?? []).length;
  }
  return rows;
}

/**
 * A LIST endpoint reached by POST — `/artifacts/batch` is the only one today.
 *
 * ⛔ WHY THIS EXISTS. `getList` unwraps the `{ items, total, has_more }` envelope, but it is a GET
 * helper, and the two batch callers used a raw `post<{ artifacts: ... }>` and read `res.artifacts`.
 * That key was retired when `/artifacts/batch` moved to the one page shape, so the read returned
 * `undefined` and `?? []` turned it into an empty list: **global search across collections and
 * workspaces silently found nothing, with no error anywhere.**
 *
 * The bare array is still accepted for the same reason `getList` accepts it — an older node, or a
 * mixed fleet mid-rollout.
 */
export async function postList<T, B = unknown>(
  url: string,
  body?: B,
  config?: Record<string, unknown>
): Promise<T[]> {
  const res = await post<T[] | { items?: T[] }, B>(url, body, config);
  if (Array.isArray(res)) return res;
  return res?.items ?? [];
}

export async function post<T, B = unknown>(
  url: string,
  body?: B,
  config?: Record<string, unknown>
): Promise<T> {
  const res = await api.post<T>(url, body, config);
  return res.data;
}

export async function put<T, B = unknown>(
  url: string,
  body?: B,
  config?: Record<string, unknown>
): Promise<T> {
  const res = await api.put<T>(url, body, config);
  return res.data;
}

export async function patch<T, B = unknown>(
  url: string,
  body?: B,
  config?: Record<string, unknown>
): Promise<T> {
  const res = await api.patch<T>(url, body, config);
  return res.data;
}

export async function del<T>(
  url: string,
  config?: Record<string, unknown>
): Promise<T> {
  const res = await api.delete<T>(url, config);
  return res.data;
}

// x-www-form-urlencoded helper. Honors the same Origin / Mantle split as the
// axios interceptor above — /auth/* goes to ORIGIN_URI (with the same carve-outs).
export async function postForm<T>(
  url: string,
  body: URLSearchParams
): Promise<T> {
  const baseUri = isOriginAuthPath(url) ? ORIGIN_URI : MANTLE_URI;
  // `originUri` is `/` in local development (Origin through the dev server): no doubled slash.
  const res = await fetch(`${baseUri.replace(/\/+$/, '')}${url}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({} as { detail?: string }));
    throw new Error(err.detail ?? 'Request failed');
  }

  return res.json() as Promise<T>;
}

export default api;
