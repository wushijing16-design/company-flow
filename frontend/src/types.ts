export type OrderItemInput = {
  product_id: string;
  formula_id: string;
  formula_version: string;
  spec_text?: string;
  unit?: string;
  qty: number;
  unit_price: number;
  discount?: number;
  tax_included?: boolean;
  notes?: string;
};

export type CreateOrderInput = {
  customer_id: string;
  order_date: string; // yyyy-mm-dd
  currency?: string;
  tax_rate?: number;
  remarks?: string;
  items: OrderItemInput[];
};

export type CreateOrderResp = {
  order_id: number;
  order_no: string;
  subtotal: number;
  tax_amount: number;
  grand_total: number;
};
// === 原有内容保留 ===

// 预览返回
export type MfgPreviewItem = {
  material_no: string
  material_name: string
  uom: string
  required: number
  stock: number
  reserved: number
  available: number
  shortage: number
}
export type MfgPreviewResponse = { materials: MfgPreviewItem[] }

// 预留/取消预留
export type ReserveItem = {
  product_id: string
  formula_id: string
  formula_version: string
  plan_kg: number
}
export type ReserveRequest = { items: ReserveItem[] }
export type ReserveResponse = { reserve_id: string; until?: string }
export type CancelReserveRequest = { reserve_id: string }

// 生成配方预览返回的一行
export type MfgMaterialRow = {
  material_no: string
  material_name: string
  uom: string
  required: number
  stock: number
  reserved: number
  available: number
  shortage: number
}

// 预留占库返回
export type MfgReserveResp = {
  reserve_id: string
}
