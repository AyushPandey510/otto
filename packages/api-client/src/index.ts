// Typed client for the LinkVault API. Shared by apps/web (React) and apps/mobile (React Native).
// No runtime dependencies: uses the global fetch available in browsers and React Native.

export type LinkStatus = "pending" | "processing" | "ready" | "failed";
export type Confidence = "high" | "medium" | "low";
export type LinkSource = "web" | "bookmarklet" | "share" | "api" | "extension" | "import";

export interface Link {
  id: number;
  url: string;
  status: LinkStatus;
  title: string | null;
  site_name: string | null;
  image_url: string | null;
  category: string | null;
  ai_category: string | null;
  content_type: string | null;
  tags: string[];
  summary: string | null;
  confidence: Confidence | null;
  note: string | null;
  source: LinkSource;
  is_read: boolean;
  /** The page is behind a paywall; the summary may be based on a teaser only. */
  paywalled?: boolean;
  error: string | null;
  created_at: string;
  /** Who decided the category: "you" (set by hand), "rule" (a site/keyword rule), "learned"
   * (matches links you filed before) or "auto" (the categorizer). */
  category_source?: CategorySource;
  /** Other likely categories, best first, for one-tap fixes ("Is this Food & Cooking?"). */
  suggestions?: string[];
  /** Short reasons for the category, for a "Why this shelf?" popover. */
  why?: string[];
  reading_minutes?: number | null;
  author?: string | null;
  /** Only on the response to a category change that switched on a site rule. */
  notice?: string | null;
}

export type CategorySource = "you" | "rule" | "learned" | "auto";

/** A filing rule: links from a site, or mentioning a keyword, go to a category. */
export interface Rule {
  kind: "site" | "keyword";
  value: string;
  category: string;
  /** learned = from your corrections (active after 2 of them); manual = you added it. */
  source: "learned" | "manual";
  hits: number;
  active: boolean;
}

export interface LinkPage {
  items: Link[];
  next_cursor: number | null;
}

export interface Category {
  id: number;
  name: string;
  is_default: boolean;
  count: number;
}

export interface Me {
  id: number;
  email: string;
  /** What the user asked to be called (they type it). Shown on their public collections. */
  name?: string | null;
  created_at?: string;
  /** False for accounts that only sign in with Google (no password set yet). */
  has_password?: boolean;
  /** A Google account is linked. */
  google?: boolean;
}

export interface Meta {
  categories: string[];
  content_types: string[];
  /** OAuth web client ID for Sign in with Google, or null when the server has it switched off. */
  google_client_id: string | null;
}

export interface AuthResult {
  token: string;
  email: string;
  /** Set by Google sign-in when it just created the account (show onboarding). */
  new_account?: boolean;
}

/** A signed-in device or browser. */
export interface Session {
  id: number;
  label: string;
  user_agent: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  current: boolean;
}

/** A hand-picked list of your links. When public, anyone with `public_url` can open it. */
export interface Collection {
  id: number;
  title: string;
  description: string | null;
  /** Fixed at creation, so renaming never breaks a shared link. */
  slug: string;
  is_public: boolean;
  /** The web address to share: <web app>/c/<slug>. Only works while `is_public` is on. */
  public_url: string;
  count: number;
  /** How many people saved the whole collection into their own vault. */
  copies: number;
  link_ids: number[];
  cover_image: string | null;
  created_at: string;
  updated_at: string;
}

/** What anyone can see of a link in a public collection: shared page data and the owner's caption,
 * never the owner's note, own shelf names or read state. `category` is the automatic one. */
export interface PublicItem {
  url: string;
  title: string | null;
  site_name: string | null;
  image_url: string | null;
  summary: string | null;
  category: string | null;
  content_type: string | null;
  tags: string[];
  reading_minutes: number | null;
  caption: string | null;
  status: LinkStatus;
}

export interface CollectionItem extends PublicItem {
  link_id: number;
  added_at: string | null;
}

export interface CollectionDetail extends Collection {
  items: CollectionItem[];
}

export interface PublicCollection {
  slug: string;
  title: string;
  description: string | null;
  /** The owner's chosen name, if they set one. Never their email. */
  owner_name: string | null;
  count: number;
  copies: number;
  updated_at: string;
  items: PublicItem[];
}

export interface CollectionPatch {
  title?: string;
  description?: string | null;
  is_public?: boolean;
}

export interface LinkQuery {
  q?: string;
  category?: string | null;
  tag?: string | null;
  content_type?: string | null;
  unread?: boolean;
  cursor?: number | null;
  limit?: number;
}

export interface LinkUpdate {
  category?: string | null;
  tags?: string[];
  note?: string | null;
  is_read?: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

export interface ClientOptions {
  /** e.g. "" for same-origin web, or "https://api.linkvault.app" for mobile. */
  baseUrl: string;
  /** Returns the current bearer token, or null when logged out. May be async (SecureStore). */
  getToken: () => string | null | Promise<string | null>;
  /** Called on 401 so the app can drop the token and show the login screen. */
  onUnauthorized?: () => void;
}

export const isProcessing = (l: Link) => l.status === "pending" || l.status === "processing";

/** Find the first http(s) URL in shared text (share sheets often put the link inside "text"). */
export function firstUrl(...values: Array<string | null | undefined>): string | null {
  for (const v of values) {
    const m = v?.match(/https?:\/\/[^\s<>"']+/i);
    if (m) return m[0];
  }
  return null;
}

export function hostOf(url: string): string {
  const m = url.match(/^[a-z]+:\/\/([^/?#:]+)/i);
  return m ? m[1].replace(/^www\./, "") : "";
}

export function createClient({ baseUrl, getToken, onUnauthorized }: ClientOptions) {
  async function request<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
    const { method = "GET", body, auth = true } = init;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) {
      const token = await getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && auth) onUnauthorized?.();
      const d = (data as { detail?: unknown }).detail;
      const msg = Array.isArray(d)
        ? d.map((x: { msg?: string }) => x.msg).join("; ")
        : typeof d === "string" ? d : res.statusText || `HTTP ${res.status}`;
      throw new ApiError(res.status, msg);
    }
    return data as T;
  }

  const qs = (q: LinkQuery) => {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(q)) {
      if (v === undefined || v === null || v === "" || v === false) continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.length ? `?${parts.join("&")}` : "";
  };

  return {
    meta: () => request<Meta>("/api/meta", { auth: false }),
    signup: (email: string, password: string, name?: string | null) =>
      request<AuthResult>("/api/auth/signup", { method: "POST", body: { email, password, name: name ?? null }, auth: false }),
    login: (email: string, password: string) =>
      request<AuthResult>("/api/auth/login", { method: "POST", body: { email, password }, auth: false }),
    /** Exchange the ID token from a Google button for a LinkVault session (signs up on first use). */
    googleSignIn: (idToken: string, label?: string) =>
      request<AuthResult>("/api/auth/google", { method: "POST", body: { id_token: idToken, label: label ?? null }, auth: false }),
    me: () => request<Me>("/api/me"),
    /** Set the name Otto greets you with (and shows on your public collections). Empty clears it. */
    updateMe: (patch: { name: string | null }) => request<Me>("/api/me", { method: "PATCH", body: patch }),
    logout: () => request<void>("/api/auth/logout", { method: "POST" }),
    logoutAll: () => request<void>("/api/auth/logout-all", { method: "POST" }),
    listSessions: () => request<Session[]>("/api/auth/sessions"),
    revokeSession: (id: number) => request<void>(`/api/auth/sessions/${id}`, { method: "DELETE" }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<void>("/api/auth/password", { method: "POST", body: { current_password: currentPassword, new_password: newPassword } }),
    /** Always succeeds (does not reveal whether the email has an account). */
    requestPasswordReset: (email: string) =>
      request<{ ok: true }>("/api/auth/password-reset/request", { method: "POST", body: { email }, auth: false }),
    /** `token` comes from the emailed link: /reset-password?token=... Returns a fresh session. */
    confirmPasswordReset: (token: string, newPassword: string) =>
      request<{ token: string; email: string }>("/api/auth/password-reset/confirm", { method: "POST", body: { token, new_password: newPassword }, auth: false }),
    deleteAccount: (password: string) => request<void>("/api/me", { method: "DELETE", body: { password } }),
    /** For accounts without a password: confirm with a fresh Google ID token instead. */
    deleteAccountWithGoogle: (idToken: string) =>
      request<void>("/api/me", { method: "DELETE", body: { google_id_token: idToken } }),

    listLinks: (q: LinkQuery = {}) => request<LinkPage>(`/api/links${qs(q)}`),
    getLink: (id: number) => request<Link>(`/api/links/${id}`),
    saveLink: (url: string, opts: { note?: string | null; source?: LinkSource } = {}) =>
      request<Link>("/api/links", { method: "POST", body: { url, note: opts.note ?? null, source: opts.source ?? "api" } }),
    updateLink: (id: number, patch: LinkUpdate) => request<Link>(`/api/links/${id}`, { method: "PATCH", body: patch }),
    deleteLink: (id: number) => request<void>(`/api/links/${id}`, { method: "DELETE" }),
    reprocess: (id: number) => request<Link>(`/api/links/${id}/reprocess`, { method: "POST" }),

    listCategories: () => request<Category[]>("/api/categories"),
    addCategory: (name: string) => request<Category>("/api/categories", { method: "POST", body: { name } }),
    deleteCategory: (id: number) => request<void>(`/api/categories/${id}`, { method: "DELETE" }),

    listCollections: () => request<Collection[]>("/api/collections"),
    getCollection: (id: number) => request<CollectionDetail>(`/api/collections/${id}`),
    createCollection: (c: { title: string; description?: string | null; is_public?: boolean; link_ids?: number[] }) =>
      request<CollectionDetail>("/api/collections", { method: "POST", body: c }),
    updateCollection: (id: number, patch: CollectionPatch) =>
      request<CollectionDetail>(`/api/collections/${id}`, { method: "PATCH", body: patch }),
    deleteCollection: (id: number) => request<void>(`/api/collections/${id}`, { method: "DELETE" }),
    /** Adding a link that is already there is a no-op. */
    addToCollection: (id: number, linkId: number, caption?: string | null) =>
      request<CollectionDetail>(`/api/collections/${id}/items`, { method: "POST", body: { link_id: linkId, caption: caption ?? null } }),
    removeFromCollection: (id: number, linkId: number) =>
      request<CollectionDetail>(`/api/collections/${id}/items/${linkId}`, { method: "DELETE" }),
    /** The public caption shown under the link. Empty or null removes it. */
    setCaption: (id: number, linkId: number, caption: string | null) =>
      request<CollectionDetail>(`/api/collections/${id}/items/${linkId}`, { method: "PATCH", body: { caption } }),
    /** `linkIds` must list every link in the collection once, in the new order. */
    reorderCollection: (id: number, linkIds: number[]) =>
      request<CollectionDetail>(`/api/collections/${id}/order`, { method: "PUT", body: { link_ids: linkIds } }),
    /** No sign-in needed. 404 when the collection doesn't exist or isn't public. */
    getPublicCollection: (slug: string) =>
      request<PublicCollection>(`/api/public/collections/${encodeURIComponent(slug)}`, { auth: false }),
    /** Copy every link of a public collection into your vault. */
    savePublicCollection: (slug: string) =>
      request<{ saved: number; already: number }>(`/api/public/collections/${encodeURIComponent(slug)}/save`, { method: "POST" }),

    listRules: () => request<Rule[]>("/api/rules"),
    /** Creates or replaces a rule. `value` is a site (any URL or host works) or a keyword. */
    putRule: (kind: Rule["kind"], value: string, category: string) =>
      request<Rule>("/api/rules", { method: "PUT", body: { kind, value, category } }),
    deleteRule: (kind: Rule["kind"], value: string) =>
      request<void>(`/api/rules/${kind}/${encodeURIComponent(value)}`, { method: "DELETE" }),
  };
}

export type LinkVaultClient = ReturnType<typeof createClient>;
