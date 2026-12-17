export interface EngineAuthSession {
  sessionToken: string;
  csrfToken: string;
  deviceName: string;
  expiresAt: number;
}

class EngineClient {
  private baseUrl: string;
  private authSession: EngineAuthSession | null = null;

  constructor() {
    this.baseUrl = this.detectDefaultBaseUrl();
  }

  private detectDefaultBaseUrl(): string {
    if (typeof window === 'undefined') return 'http://127.0.0.1:8765';
    const { protocol, hostname, port } = window.location;
    // If served directly from the local Python engine (port 8765 or custom local port), use same-origin
    if ((hostname === '127.0.0.1' || hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) && port !== '3000' && port !== '5173') {
      return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
    }
    return 'http://127.0.0.1:8765';
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setAuthSession(session: EngineAuthSession | null): void {
    this.authSession = session;
  }

  getAuthSession(): EngineAuthSession | null {
    return this.authSession;
  }

  isHttpsMixedContentBlocked(): boolean {
    if (typeof window === 'undefined') return false;
    return window.location.protocol === 'https:' && this.baseUrl.startsWith('http://');
  }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'NetPulseUI',
      ...(options.headers as Record<string, string> | undefined),
    };

    if (this.authSession) {
      headers['Authorization'] = `Bearer ${this.authSession.sessionToken}`;
      if (options.method && options.method !== 'GET') {
        headers['X-CSRF-Token'] = this.authSession.csrfToken;
      }
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);

    try {
      const resp = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      if (!resp.ok) {
        const text = await resp.text();
        let detail = text;
        try {
          const parsed = JSON.parse(text);
          detail = parsed.detail || parsed.reason || text;
        } catch {
          // keep text
        }
        throw new Error(detail || `HTTP ${resp.status}`);
      }
      const ct = resp.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        return (await resp.json()) as T;
      }
      return (await resp.text()) as unknown as T;
    } finally {
      window.clearTimeout(timer);
    }
  }

  createWebSocket(onMessage: (data: unknown) => void, onStatus: (connected: boolean) => void): WebSocket | null {
    try {
      const wsBase = this.baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
      const tokenParam = this.authSession ? `?token=${encodeURIComponent(this.authSession.sessionToken)}` : '';
      const ws = new WebSocket(`${wsBase}/ws/telemetry${tokenParam}`);
      ws.onopen = () => onStatus(true);
      ws.onclose = () => onStatus(false);
      ws.onerror = () => onStatus(false);
      ws.onmessage = (evt) => {
        try {
          onMessage(JSON.parse(evt.data));
        } catch {
          // ignore malformed frame
        }
      };
      return ws;
    } catch {
      onStatus(false);
      return null;
    }
  }
}

export const engineClient = new EngineClient();
