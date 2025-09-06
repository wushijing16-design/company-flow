export const API_BASE  = 'http://127.0.0.1:5000';

  import.meta.env.VITE_API_BASE || 'http://127.0.0.1:5000';

export type JsonResp<T = unknown> = {
  ok: boolean;
  status: number;
  data?: T;
  text?: string;
};

export async function postJSON<T>(url: string, body: unknown): Promise<JsonResp<T>> {
  try {
    const resp = await fetch(API_BASE + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const isJson = resp.headers.get('content-type')?.includes('application/json');
    let payload: any = undefined;
    try {
      payload = isJson ? await resp.json() : await resp.text();
    } catch (_) {
      // ignore parse error
    }
    return {
      ok: resp.ok,
      status: resp.status,
      data: isJson ? payload : undefined,
      text: !isJson ? (payload as string) : undefined,
    };
  } catch (e: any) {
    return { ok: false, status: 0, data: undefined, text: e?.message || String(e) };
  }
}

export async function getJSON<T>(url: string): Promise<JsonResp<T>> {
  try {
    const resp = await fetch(API_BASE + url);
    const isJson = resp.headers.get('content-type')?.includes('application/json');
    let payload: any = undefined;
    try {
      payload = isJson ? await resp.json() : await resp.text();
    } catch (_) {}
    return {
      ok: resp.ok,
      status: resp.status,
      data: isJson ? payload : undefined,
      text: !isJson ? (payload as string) : undefined,
    };
  } catch (e: any) {
    return { ok: false, status: 0, data: undefined, text: e?.message || String(e) };
  }
}

export function safeErrorMessage(res: any) {
  return (
    res?.data?.error ||
    res?.data?.message ||
    res?.error ||
    res?.text ||
    `HTTP ${res?.status ?? 'ERR'}`
  );
}
