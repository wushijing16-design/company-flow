import React, { useMemo, useState } from 'react';
import { postJSON, safeErrorMessage, getJSON, API_BASE } from '../api';
import type { CreateOrderInput, CreateOrderResp, OrderItemInput } from '../types';

type MfgMaterialRow = {
  material_no: string;
  material_name: string;
  uom: string;
  required: number;
  stock: number;
  reserved: number;
  available: number;
  shortage: number;
};

const today = () => new Date().toISOString().slice(0, 10);

const defaultItem: OrderItemInput = {
  product_id: '25079',
  formula_id: 'F-MEO-30',
  formula_version: '3.0',
  spec_text: '20ml',
  unit: 'pcs',
  qty: 1,
  unit_price: 10,
  discount: 0,
  tax_included: true,
};

export default function OrderCreator() {
  const [mode, setMode] = useState<'样板单' | '销售订单'>('销售订单');
  const [customer, setCustomer] = useState('CUST001');
  const [orderDate, setOrderDate] = useState(today());
  const [taxRate, setTaxRate] = useState(0.13);
  const [remarks, setRemarks] = useState('');
  const [rows, setRows] = useState<OrderItemInput[]>([{ ...defaultItem }]);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string }>();

  // —— 原料需求预览 state ——
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRows, setPreviewRows] = useState<MfgMaterialRow[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // 规格 → 单件重量(kg) 的简易换算
  function 规格装量KG(spec: string): number {
    const m = /(\d+(?:\.\d+)?)\s*ml/i.exec(spec || '');
    if (m) return parseFloat(m[1]) / 1000; // ml -> kg，密度近似按1
    return 0;
  }

  // 生成 /mfg/preview 的请求体
  function buildPreviewPayload() {
    return {
      items: rows.map((r) => {
        const kgPerUnit = 规格装量KG(r.spec_text);
        const planKg = kgPerUnit * Number(r.qty || 0);
        return {
          product_id: r.product_id,
          formula_id: r.formula_id,
          formula_version: r.formula_version,
          plan_kg: Number(planKg.toFixed(6)),
        };
      }),
    };
  }

  // 点击“生成配方预览”
  async function onPreviewMfg() {
    try {
      setPreviewError(null);
      setPreviewRows(null);
      setPreviewLoading(true);

      const payload = buildPreviewPayload();
      const res = await fetch(`${API_BASE}/mfg/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify(payload),
      });

      let json: any = null;
      try {
        json = await res.json();
      } catch {
        throw new Error(`预览接口返回不是 JSON（HTTP ${res.status}）`);
      }
      if (!res.ok) {
        const msg = json?.error || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      if (!json || !Array.isArray(json.materials)) {
        throw new Error('返回结果缺少 materials');
      }
      setPreviewRows(json.materials as MfgMaterialRow[]);
    } catch (err: any) {
      setPreviewError(err?.message || String(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  const subtotal = useMemo(
    () =>
      rows.reduce((s, r) => {
        const line = Number(r.qty) * Number(r.unit_price) * (1 - Number(r.discount || 0));
        return s + line;
      }, 0),
    [rows]
  );
  const grandTotal = useMemo(() => subtotal * (1 + Number(taxRate || 0)), [subtotal, taxRate]);

  const addRow = () => setRows((v) => [...v, { ...defaultItem }]);
  const delRow = (i: number) => setRows((v) => (v.length > 1 ? v.filter((_, idx) => idx !== i) : v));
  const updateRow = (i: number, patch: Partial<OrderItemInput>) =>
    setRows((v) => v.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));

// 计算 plan_kg：把当前订单每行的（数量 * 规格换算KG）汇总
function calcPlanKg(rows: Row[]): number {
  // 你之前已经写了 `规格装量KG(specText)`，这里直接调用
  const kg = rows.reduce((acc, r) => acc + (Number(r.qty) || 0) * 规格装量KG(r.spec), 0);
  return Number(kg.toFixed(6));
}

async function handleCommitReserve() {
  try {
    setSubmitting(true);
    const plan_kg = calcPlanKg(rows);
    const payload = {
      order_id: createdOrderId ?? undefined, // 可选
      items: [{
        product_id: rows[0]?.productId || '25079',      // 简化：用第一行的成品信息（你也可以做多行合并）
        formula_id:  rows[0]?.formulaId  || 'F-MEO-30',
        formula_version: rows[0]?.formulaVer || '3.0',
        plan_kg,
      }]
    };
    const res = await commitReserve(payload);
    setReserveId(res.reserve_id);
    setNotice({ type: 'ok', text: `预留成功，单号 #${res.reserve_id}` });
  } catch (e:any) {
    setNotice({ type: 'error', text: e.message || '预留失败' });
  } finally {
    setSubmitting(false);
  }
}

async function handleCancelReserve() {
  if (!reserveId) { setNotice({ type: 'error', text: '无可释放的预留' }); return; }
  try {
    setSubmitting(true);
    const res = await cancelReserve(reserveId);
    setNotice({ type: 'ok', text: `已释放预留 #${res.reserve_id}` });
    setReserveId(undefined);
  } catch (e:any) {
    setNotice({ type: 'error', text: e.message || '释放失败' });
  } finally {
    setSubmitting(false);
  }

  async function onSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setNotice(undefined);
    const payload: CreateOrderInput = {
      customer_id: customer,
      order_date: orderDate,
      currency: 'CNY',
      tax_rate: taxRate,
      remarks,
      items: rows,
    };
    const res = await postJSON<CreateOrderResp>('/orders', payload);
    if (!res || !res.ok) {
      setNotice({ type: 'error', text: `提交失败：${safeErrorMessage(res)}` });
      setSubmitting(false);
      return;
    }
    setNotice({ type: 'ok', text: `创建成功，单号：${(res.data as any)?.order_no}` });
    setSubmitting(false);
  }

  async function onPrintLatest() {
    const list = await getJSON<{ order_id: number; order_no: string }[]>('/orders');
    if (!list.ok || !list.data?.length) {
      setNotice({ type: 'error', text: `无法获取订单列表：${safeErrorMessage(list)}` });
      return;
    }
    const oid = list.data[0].order_id;
    window.open(`${API_BASE}/print/order/${oid}.pdf`, '_blank');
  }

  return (
    <main className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3">
        <button
          className={`px-3 py-1 rounded ${mode === '样板单' ? 'bg-black text-white' : 'bg-gray-200'}`}
          onClick={() => setMode('样板单')}
          disabled
          title="样板单暂只做示意，当前以销售订单为主"
        >
          样板单
        </button>
        <button
          className={`px-3 py-1 rounded ${mode === '销售订单' ? 'bg-black text-white' : 'bg-gray-200'}`}
          onClick={() => setMode('销售订单')}
        >
          销售订单
        </button>
      </div>

      <section className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col">
            <span>客户</span>
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} className="border px-2 py-1 rounded" />
          </label>
          <label className="flex flex-col">
            <span>下单日期</span>
            <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="border px-2 py-1 rounded" />
          </label>
          <label className="flex flex-col">
            <span>税率</span>
            <input
              type="number"
              step="0.01"
              value={taxRate}
              onChange={(e) => setTaxRate(Number(e.target.value))}
              className="border px-2 py-1 rounded"
            />
          </label>
        </div>
        <label className="flex flex-col">
          <span>备注</span>
          <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className="border px-2 py-1 rounded" />
        </label>
      </section>

      <section className="space-y-2">
        <div className="text-lg font-semibold">订单明细</div>
        <table className="w-full border text-sm">
          <thead>
            <tr className="bg-gray-50">
              <th className="border px-2 py-1">成品编码</th>
              <th className="border px-2 py-1">规格</th>
              <th className="border px-2 py-1">数量</th>
              <th className="border px-2 py-1">单位</th>
              <th className="border px-2 py-1">含税单价</th>
              <th className="border px-2 py-1">折扣</th>
              <th className="border px-2 py-1">配方编号/版本</th>
              <th className="border px-2 py-1">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="border px-2 py-1">
                  <input value={r.product_id} onChange={(e) => updateRow(i, { product_id: e.target.value })} className="border px-2 py-1 rounded w-28" />
                </td>
                <td className="border px-2 py-1">
                  <input value={r.spec_text} onChange={(e) => updateRow(i, { spec_text: e.target.value })} className="border px-2 py-1 rounded w-24" />
                </td>
                <td className="border px-2 py-1">
                  <input type="number" min={0} step="1" value={r.qty}
                    onChange={(e) => updateRow(i, { qty: Number(e.target.value) })} className="border px-2 py-1 rounded w-20" />
                </td>
                <td className="border px-2 py-1">
                  <input value={r.unit} onChange={(e) => updateRow(i, { unit: e.target.value })} className="border px-2 py-1 rounded w-16" />
                </td>
                <td className="border px-2 py-1">
                  <input type="number" min={0} step="0.01" value={r.unit_price}
                    onChange={(e) => updateRow(i, { unit_price: Number(e.target.value) })} className="border px-2 py-1 rounded w-24" />
                </td>
                <td className="border px-2 py-1">
                  <input type="number" min={0} max={1} step="0.01" value={r.discount ?? 0}
                    onChange={(e) => updateRow(i, { discount: Number(e.target.value) })} className="border px-2 py-1 rounded w-20" />
                </td>
                <td className="border px-2 py-1">
                  <div className="flex items-center gap-2">
                    <input value={r.formula_id} onChange={(e) => updateRow(i, { formula_id: e.target.value })} className="border px-2 py-1 rounded w-24" />
                    <input value={r.formula_version} onChange={(e) => updateRow(i, { formula_version: e.target.value })} className="border px-2 py-1 rounded w-16" />
                  </div>
                </td>
                <td className="border px-2 py-1">
                  <button className="px-2 py-1 bg-red-100 rounded" onClick={() => delRow(i)}>删除</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <button className="px-3 py-1 bg-gray-200 rounded" onClick={addRow}>新增一行</button>
        </div>
      </section>

      <section className="flex items-center gap-6 text-sm">
        <div>小计：¥{subtotal.toFixed(2)}</div>
        <div>合计：¥{grandTotal.toFixed(2)}</div>
      </section>

      {previewError && (
        <div style={{ color: 'red', marginTop: 12 }}>预览失败：{previewError}</div>
      )}

      {previewRows && (
        <div style={{ marginTop: 16 }}>
          <h3>生产配方—原料需求预览</h3>
          <table border={1} cellPadding={6} style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th>原料编码</th>
                <th>原料名称</th>
                <th>单位</th>
                <th>需求量</th>
                <th>库存</th>
                <th>已预留</th>
                <th>可用</th>
                <th>缺料</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((r) => (
                <tr key={r.material_no} style={{ background: r.shortage > 0 ? '#ffecec' : 'transparent' }}>
                  <td>{r.material_no}</td>
                  <td>{r.material_name}</td>
                  <td>{r.uom}</td>
                  <td>{r.required.toFixed(3)}</td>
                  <td>{r.stock.toFixed(3)}</td>
                  <td>{r.reserved.toFixed(3)}</td>
                  <td>{r.available.toFixed(3)}</td>
                  <td style={{ color: r.shortage > 0 ? 'red' : undefined }}>
                    {r.shortage.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 8, color: '#666' }}>* 红色行表示缺料，需要先安排采购或调整批量。</div>
        </div>
        <div style={{ marginTop: 12, display: 'flex', gap: 12 }}>
          <button disabled={submitting} onClick={handleCommitReserve}>预留（锁库）</button>
          <button disabled={submitting || !reserveId} onClick={handleCancelReserve}>释放预留</button>
         {reserveId ? <span>当前预留单：#{reserveId}</span> : null}
       </div>

      )}

      <section className="flex items-center gap-3">
        <button
          className={`px-4 py-2 rounded text-white ${submitting ? 'bg-gray-400 cursor-not-allowed' : 'bg-black'}`}
          onClick={onSubmit}
          disabled={submitting}
        >
          {submitting ? '提交中…' : '提交销售订单'}
        </button>
        <button className="px-4 py-2 rounded bg-gray-200" onClick={onPrintLatest}>
          PDF打印（最近一张）
        </button>
        <button onClick={onPreviewMfg} disabled={previewLoading || rows.length === 0}>
          {previewLoading ? '计算中...' : '生成配方预览'}
        </button>

        {notice && (
          <span className={notice.type === 'error' ? 'text-red-600' : 'text-green-600'}>
            {notice.text}
          </span>
        )}
      </section>
    </main>
  );
}
