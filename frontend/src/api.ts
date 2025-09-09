// frontend/src/api.ts

export const API_BASE =
  import.meta.env.VITE_API_BASE || 'http://127.0.0.1:5000';

export type JsonResp<T = unknown> = {
  ok: boolean;
  status: number;
  data?: T;
  text?: string;
};

// 通用请求封装
async function request<T>(
  url: string,
  options: RequestInit = {}
): Promise<JsonResp<T>> {
  try {
    const resp = await fetch(API_BASE + url, {
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
        ...(options.headers || {}),
      },
      ...options,
    });

    const ct = resp.headers.get('content-type') || '';
    let payload: any = undefined;
    try {
      payload = ct.includes('application/json')
        ? await resp.json()
        : await resp.text();
    } catch {}

    return {
      ok: resp.ok,
      status: resp.status,
      data: typeof payload === 'string' ? undefined : payload,
      text: typeof payload === 'string' ? payload : undefined,
    };
  } catch (e: any) {
    return {
      ok: false,
      status: 0,
      data: undefined,
      text: e?.message || String(e),
    };
  }
}

export const getJSON = <T>(url: string) => request<T>(url);

export const postJSON = <T>(url: string, body: unknown) =>
  request<T>(url, { method: 'POST', body: JSON.stringify(body) });

/** ====== 生产预览/预留相关类型 ====== */

export type MfgPreviewItem = {
  product_id: string;       // 成品编码
  formula_id: string;       // 配方编号，如 "F-MEO-30"
  formula_version: string;  // 版本，如 "3.0"
  plan_kg: number;          // 计划生产批量（kg）
};

export type MfgMaterialRow = {
  material_no: string;
  material_name: string;
  uom: string;
  required: number;
  stock: number;
  reserved: number;
  available: number;
  shortage: number;
};

export type MfgPreviewResp = {
  materials: MfgMaterialRow[];
};

/** ====== 1) 预览接口（/mfg/preview） ====== */
export async function mfgPreview(items: MfgPreviewItem[]) {
  return postJSON<MfgPreviewResp>('/mfg/preview', { items });
}

/** ====== 2) 预留接口（/mfg/reserve） ====== */
export async function mfgReserve(
  order_id: number,
  items: MfgPreviewItem[]
) {
  return postJSON<{ reserve_id: number }>('/mfg/reserve', {
    order_id,
    items,
  });
}

/** ====== 3) 取消预留接口（/mfg/cancel_reserve） ====== */
export async function mfgCancelReserve(reserve_id: number) {
  return postJSON<{ ok: true }>('/mfg/cancel_reserve', { reserve_id });
}
