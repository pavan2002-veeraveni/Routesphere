import { CircuitBreaker } from './circuitBreaker';

export interface HttpCallOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  requestId?: string;
}

export async function resilientFetchJson<T>(
  url: string,
  breaker: CircuitBreaker,
  options: HttpCallOptions = {}
): Promise<T> {
  const { method = 'GET', body, headers = {}, timeoutMs = 5000, retries = 2, requestId } = options;

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await breaker.execute(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(url, {
            method,
            headers: {
              'Content-Type': 'application/json',
              ...(requestId ? { 'X-Request-ID': requestId } : {}),
              ...headers,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
          });
          if (!res.ok) {
            const text = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 200)}`);
          }
          return (await res.json()) as T;
        } finally {
          clearTimeout(timer);
        }
      });
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries && breaker.getState() !== 'OPEN') {
        const backoffMs = Math.min(200 * 2 ** attempt, 1500);
        await new Promise((r) => setTimeout(r, backoffMs));
      } else {
        break;
      }
    }
  }
  throw lastError ?? new Error(`Request failed: ${url}`);
}
