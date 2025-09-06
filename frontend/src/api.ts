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

export async function commitReserve(payload: {
  order_id?: number;
  items: { product_id: string; formula_id: string; formula_version: string; plan_kg: number }[];
}) {
  const r = await fetch(`${API_BASE}/mfg/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...NGROK_HEADERS },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data as { reserve_id: number; status: string; lines: any[] };
}

export async function cancelReserve(reserve_id: number) {
  const r = await fetch(`${API_BASE}/mfg/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...NGROK_HEADERS },
    body: JSON.stringify({ reserve_id }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data as { reserve_id: number; status: string };
}
