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
