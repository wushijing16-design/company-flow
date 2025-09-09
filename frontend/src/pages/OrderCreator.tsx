import React, { useMemo, useState } from "react";
import { API_BASE, getJSON, postJSON, mfgPreview, mfgReserve, mfgCancelReserve } from "../api";
import type { CreateOrderInput, CreateOrderResp, OrderItemInput } from "../types";

/** 将“20ml / 30ml / 0.5kg / 200g …”换算成每个成品的 kg 重量 */
function kgPerUnit(specText: string): number {
  if (!specText) return 0;
  const ml = /(\d+(?:\.\d+)?)\s*ml/i.exec(specText)?.[1];
  if (ml) return parseFloat(ml) / 1000;           // 1ml≈1g≈0.001kg

  const kg = /(\d+(?:\.\d+)?)\s*kg/i.exec(specText)?.[1];
  if (kg) return parseFloat(kg);

  const g = /(\d+(?:\.\d+)?)\s*g/i.exec(specText)?.[1];
  if (g) return parseFloat(g) / 1000;

  return 0;
}

/** 原料预览表格行（UI 用，避免和你 types.ts 里的类型冲突） */
type MfgRow = {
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
  product_id: "25079",
  formula_id: "F-MEO-30",
  formula_version: "3.0",
  spec_text: "20ml",
  unit: "pcs",
  qty: 1,
  unit_price: 10,
  discount: 0,
  tax_included: true,
};

export default function OrderCreator() {
  // 顶部头信息
  const [mode, setMode] = useState<"样板单" | "销售订单">("销售订单");
  const [customer, setCustomer] = useState("CUST001");
  const [orderDate, setOrderDate] = useState(today());
  const [taxRate, setTaxRate] = useState(0.13);
  const [remarks, setRemarks] = useState("");

  // 明细
  const [rows, setRows] = useState<OrderItemInput[]>([{ ...defaultItem }]);

  // 状态提示/提交
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string }>();

  // 预览
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRows, setPreviewRows] = useState<MfgRow[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // 预留
  const [reserving, setReserving] = useState(false);
  const [reserveId, setReserveId] = useState<string | null>(null);

  // —— 工具：从明细构造 mfg items —— //
  function buildMfgItems() {
    return rows
      .filter((r) => r.product_id && r.formula_id && r.formula_version && Number(r.qty) > 0)
      .map((r) => ({
        product_id: r.product_id,
        formula_id: r.formula_id,
        formula_version: String(r.formula_version),
        plan_kg: Number((kgPerUnit(r.spec_text) * Number(r.qty || 0)).toFixed(6)),
      }));
  }

  // —— 预览 —— //
  async function onPreviewMfg() {
    try {
      setPreviewError(null);
      setPreviewRows(null);
      setPreviewLoading(true);

      const items = buildMfgItems();
      if (!items.length) throw new Error("请先填写订单明细");

      const res = await mfgPreview(items);
      if (!res.ok) throw new Error(res.text || `HTTP ${res.status}`);

      setPreviewRows((res.data?.materials || []) as MfgRow[]);
    } catch (e: any) {
      setPreviewError(e?.message || String(e));
    } finally {
      setPreviewLoading(false);
    }
  }

  // —— 预留/释放 —— //
  async function onReserve() {
    if (reserving) return;
    try {
      setReserving(true);
      const items = buildMfgItems();
      if (!items.length) throw new Error("请先填写订单明细");

      const res = await mfgReserve(items);
      if (!res.ok) throw new Error(res.text || `HTTP ${res.status}`);

      setReserveId(res.data?.reserve_id || null);
    } catch (e: any) {
      alert(`预留失败：${e?.message || e}`);
    } finally {
      setReserving(false);
    }
  }

  async function onCancelReserve() {
    if (!reserveId) return;
    if (!confirm(`释放当前预留（${reserveId}）？`)) return;
    try {
      const res = await mfgCancelReserve(reserveId);
      if (!res.ok) throw new Error(res.text || `HTTP ${res.status}`);
      setReserveId(null);
    } catch (e: any) {
      alert(`释放失败：${e?.message || e}`);
    }
  }

  // —— 创建销售订单 —— //
  async function onSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setNotice(undefined);
    try {
      const payload: CreateOrderInput = {
        customer_id: customer,
        order_date: orderDate,
        currency: "CNY",
        tax_rate: taxRate,
        remarks,
        items: rows,
      };
      const res = await postJSON<CreateOrderResp>("/orders", payload);
      if (!res?.ok) throw new Error(res?.text || "提交失败");
      setNotice({ type: "ok", text: `创建成功，单号：${(res.data as any)?.order_no}` });
    } catch (e: any) {
      setNotice({ type: "error", text: e?.message || "提交失败" });
    } finally {
      setSubmitting(false);
    }
  }

  // —— 打印最近一张 —— //
  async function onPrintLatest() {
    const list = await getJSON<{ order_id: number; order_no: string }[]>("/orders");
    if (!list.ok || !list.data?.length) {
      setNotice({ type: "error", text: list.text || "无法获取订单列表" });
      return;
    }
    const oid = list.data[0].order_id;
    window.open(`${API_BASE}/print/order/${oid}.pdf`, "_blank");
  }

  // —— 计算金额 —— //
  const subtotal = useMemo(
    () =>
      rows.reduce((s, r) => s + Number(r.qty) * Number(r.unit_price) * (1 - Number(r.discount || 0)), 0),
    [rows]
  );
  const grandTotal = useMemo(() => subtotal * (1 + Number(taxRate || 0)), [subtotal, taxRate]);

  // —— 明细 helpers —— //
  const addRow = () => setRows((v) => [...v, { ...defaultItem }]);
  const delRow = (i: number) => setRows((v) => (v.length > 1 ? v.filter((_, idx) => idx !== i) : v));
  const updateRow = (i: number, patch: Partial<OrderItemInput>) =>
    setRows((v) => v.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));

  // —— UI —— //
  return (
    <main className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3">
        <button
          className={`px-3 py-1 rounded ${mode === "样板单" ? "bg-black text-white" : "bg-gray-200"}`}
          onClick={() => setMode("样板单")}
          disabled
          title="样板单暂只做示意，当前以销售订单为主"
        >
          样板单
        </button>
        <button
          className={`px-3 py-1 rounded ${mode === "销售订单" ? "bg-black text-white" : "bg-gray-200"}`}
          onClick={() => setMode("销售订单")}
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
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={r.qty}
                    onChange={(e) => updateRow(i, { qty: Number(e.target.value) })}
                    className="border px-2 py-1 rounded w-20"
                  />
                </td>
                <td className="border px-2 py-1">
                  <input value={r.unit} onChange={(e) => updateRow(i, { unit: e.target.value })} className="border px-2 py-1 rounded w-16" />
                </td>
                <td className="border px-2 py-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={r.unit_price}
                    onChange={(e) => updateRow(i, { unit_price: Number(e.target.value) })}
                    className="border px-2 py-1 rounded w-24"
                  />
                </td>
                <td className="border px-2 py-1">
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step="0.01"
                    value={r.discount ?? 0}
                    onChange={(e) => updateRow(i, { discount: Number(e.target.value) })}
                    className="border px-2 py-1 rounded w-20"
                  />
                </td>
                <td className="border px-2 py-1">
                  <div className="flex items-center gap-2">
                    <input value={r.formula_id} onChange={(e) => updateRow(i, { formula_id: e.target.value })} className="border px-2 py-1 rounded w-24" />
                    <input value={r.formula_version} onChange={(e) => updateRow(i, { formula_version: e.target.value })} className="border px-2 py-1 rounded w-16" />
                  </div>
                </td>
                <td className="border px-2 py-1">
                  <button className="px-2 py-1 bg-red-100 rounded" onClick={() => delRow(i)}>
                    删除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <button className="px-3 py-1 bg-gray-200 rounded" onClick={addRow}>
            新增一行
          </button>
        </div>
      </section>

      <section className="flex items-center gap-6 text-sm">
        <div>小计：¥{subtotal.toFixed(2)}</div>
        <div>合计：¥{grandTotal.toFixed(2)}</div>
      </section>

      {previewError && <div style={{ color: "red", marginTop: 12 }}>预览失败：{previewError}</div>}

      {previewRows && (
        <>
          <div style={{ marginTop: 16 }}>
            <h3>生产配方—原料需求预览</h3>
            <table border={1} cellPadding={6} style={{ borderCollapse: "collapse", width: "100%" }}>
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
                  <tr key={r.material_no} style={{ background: r.shortage > 0 ? "#ffecec" : "transparent" }}>
                    <td>{r.material_no}</td>
                    <td>{r.material_name}</td>
                    <td>{r.uom}</td>
                    <td>{r.required.toFixed(3)}</td>
                    <td>{r.stock.toFixed(3)}</td>
                    <td>{r.reserved.toFixed(3)}</td>
                    <td>{r.available.toFixed(3)}</td>
                    <td style={{ color: r.shortage > 0 ? "red" : undefined }}>{r.shortage.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: 8, color: "#666" }}>* 红色行表示缺料，需要先安排采购或调整批量。</div>
          </div>

          <div style={{ marginTop: 12, display: "flex", gap: 12 }}>
            <button className="px-4 py-2 rounded bg-black text-white" onClick={onReserve} disabled={reserving || !!reserveId}>
              {reserving ? "预留中…" : "预留占库"}
            </button>
            <button className="px-4 py-2 rounded bg-gray-200" onClick={onCancelReserve} disabled={!reserveId}>
              释放预留
            </button>
            {reserveId ? <span>当前预留单：#{reserveId}</span> : null}
          </div>
        </>
      )}

      <section className="flex items-center gap-3">
        <button
          className={`px-4 py-2 rounded text-white ${submitting ? "bg-gray-400 cursor-not-allowed" : "bg-black"}`}
          onClick={onSubmit}
          disabled={submitting}
        >
          {submitting ? "提交中…" : "提交销售订单"}
        </button>
        <button className="px-4 py-2 rounded bg-gray-200" onClick={onPrintLatest}>
          PDF打印（最近一张）
        </button>
        <button className="px-4 py-2 rounded bg-gray-200" onClick={onPreviewMfg} disabled={previewLoading || rows.length === 0}>
          {previewLoading ? "计算中…" : "生成配方预览"}
        </button>

        {notice && <span className={notice.type === "error" ? "text-red-600" : "text-green-600"}>{notice.text}</span>}
      </section>
    </main>
  );
}
