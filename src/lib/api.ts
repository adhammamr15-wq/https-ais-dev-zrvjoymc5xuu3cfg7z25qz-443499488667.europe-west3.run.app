const memoryTokens = new Map<string, string>();

export function setPortalToken(portal: 'customer' | 'restaurant' | 'admin', token: string | null): void {
  if (token) {
    memoryTokens.set(portal, token);
  } else {
    memoryTokens.delete(portal);
  }
}

export function getPortalToken(portal: 'customer' | 'restaurant' | 'admin'): string | null {
  return memoryTokens.get(portal) || null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isDemoClient(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.pathname === '/demo' || window.location.pathname.startsWith('/demo/'))
  );
}

function resolveApiUrl(url: string): string {
  if (isDemoClient() && (url === '/api' || url.startsWith('/api/'))) {
    return '/demo-api' + url.slice('/api'.length);
  }
  return url;
}

export async function apiRequest<T>(
  portal: 'customer' | 'restaurant' | 'admin',
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getPortalToken(portal);
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(url), { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data?.error || 'حدث خطأ غير متوقع أثناء الاتصال بالخادم.',
      res.status,
      data?.code
    );
  }
  return data as T;
}

export function connectRealtimeSocket(
  params: { channel: 'customer' | 'restaurant' | 'admin'; restaurantId?: string; userId?: string },
  onEvent: (event: string, payload: unknown) => void
): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void connect();
    }, 3000);
  };

  const connect = async () => {
    if (closed) return;
    const token = getPortalToken(params.channel);
    if (!token) return;

    let ticket: string;
    try {
      const res = await apiRequest<{ ticket: string }>(params.channel, '/api/ws-ticket', {
        method: 'POST',
      });
      ticket = res.ticket;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        return;
      }
      scheduleReconnect();
      return;
    }

    if (closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ ticket });
    socket = new WebSocket(`${proto}://${window.location.host}/ws?${q.toString()}`);

    socket.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg?.event) onEvent(msg.event, msg.payload);
      } catch {
        // Ignore malformed packets
      }
    };

    socket.onclose = (evt) => {
      if (closed) return;
      if (evt.code === 4001) {
        // Ticket rejected or session expired — retry once with fresh ticket only if token still exists
        if (!getPortalToken(params.channel)) return;
      }
      scheduleReconnect();
    };
  };

  void connect();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    if (socket && socket.readyState <= WebSocket.OPEN) {
      socket.close();
    }
  };
}
