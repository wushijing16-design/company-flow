import csv
from io import StringIO
import os, datetime
from decimal import Decimal
from flask import Flask, request, jsonify,Response
from flask_cors import CORS
from sqlalchemy import (create_engine, Column, Integer, String, Date, DateTime,
                        Float, ForeignKey, Numeric, func)
from sqlalchemy.orm import sessionmaker, declarative_base, relationship, scoped_session
from dotenv import load_dotenv
from flask import render_template, make_response
import pdfkit



load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///orders.db")

engine = create_engine(DATABASE_URL, echo=False, future=True)
Session = scoped_session(sessionmaker(bind=engine, autoflush=False, autocommit=False))
Base = declarative_base()

WKHTMLTOPDF = r"C:\Program Files\wkhtmltopdf\bin\wkhtmltopdf.exe"  # 按你的实际路径
config = pdfkit.configuration(wkhtmltopdf=WKHTMLTOPDF)


class Order(Base):
    __tablename__ = "orders"
    id = Column(Integer, primary_key=True)
    order_no = Column(String(32), unique=True, index=True)
    customer_id = Column(String(64), nullable=False)
    order_date = Column(Date, nullable=False, default=datetime.date.today)
    currency = Column(String(8), default="CNY")
    tax_rate = Column(Numeric(6,4), default=Decimal("0.0000"))  # 0.13 表示13%
    remarks = Column(String(500))
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    items = relationship("OrderItem", back_populates="order", cascade="all, delete-orphan")

class OrderItem(Base):
    __tablename__ = "order_items"
    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("orders.id"), index=True, nullable=False)
    product_id = Column(String(64), nullable=False)
    formula_id = Column(String(64), nullable=False)
    formula_version = Column(String(32), nullable=False)
    spec_text = Column(String(128), default="")
    unit = Column(String(16), default="pcs")
    qty = Column(Numeric(18,3), nullable=False)
    unit_price = Column(Numeric(18,4), nullable=False)
    tax_included = Column(Integer, default=1)  # 1是含税价，0是不含税
    discount = Column(Numeric(6,4), default=Decimal("0"))  # 0~1
    line_total = Column(Numeric(18,4))  # 含税或不含税的小计，按 tax_included 解释
    notes = Column(String(300), default="")
    order = relationship("Order", back_populates="items")

Base.metadata.create_all(engine)

# ====== 原料/配方/库存（示例模型） ======
class Material(Base):
    __tablename__ = "materials"
    id = Column(Integer, primary_key=True)
    mat_no = Column(String(50), unique=True, index=True)   # 原料编码
    name = Column(String(200))
    uom  = Column(String(16), default="kg")

class FormulaHeader(Base):
    __tablename__ = "formula_headers"
    id = Column(Integer, primary_key=True)
    product_id = Column(String(64), index=True)            # 成品编码
    code = Column(String(64))                               # 配方编号，比如 F-MEO-30
    version = Column(String(32))                            # 版本
    frozen = Column(Integer, default=1)                     # 1 冻结
    yield_rate = Column(Numeric(10,6), default=Decimal("1.0"))

class FormulaItem(Base):
    __tablename__ = "formula_items"
    id = Column(Integer, primary_key=True)
    hdr_id = Column(Integer, ForeignKey("formula_headers.id"), index=True)
    material_id = Column(Integer, ForeignKey("materials.id"))
    qty_per_kg = Column(Numeric(18,6))                      # 生产 1 kg 成品所需此原料 kg 数
    material = relationship("Material")

class Inventory(Base):
    __tablename__ = "inventory"
    id = Column(Integer, primary_key=True)
    material_id = Column(Integer, ForeignKey("materials.id"))
    location = Column(String(64), default="MAIN")
    lot_no = Column(String(64), default="LOT")
    qty = Column(Numeric(18,3), default=Decimal("0"))        # 总存量
    reserved = Column(Numeric(18,3), default=Decimal("0"))   # 已预留
    material = relationship("Material")
# === 新增：预留单头/行 ===
class MfgReserveHdr(Base):
    __tablename__ = "mfg_reserve_hdr"
    id = Column(Integer, primary_key=True)
    source_order_id = Column(Integer, nullable=True)    # 可选：来源销售订单 ID
    status = Column(String(16), default="reserved")     # reserved / released
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

class MfgReserveLine(Base):
    __tablename__ = "mfg_reserve_line"
    id = Column(Integer, primary_key=True)
    hdr_id = Column(Integer, ForeignKey("mfg_reserve_hdr.id"), index=True)
    material_id = Column(Integer, ForeignKey("materials.id"))
    qty = Column(Numeric(18, 3), nullable=False)        # 本次预留数量（kg）
    material = relationship("Material")


app = Flask(__name__)
from flask_cors import CORS

CORS(app, resources={
    r"/*": {
        "origins": "*",
        "allow_headers": ["Content-Type", "ngrok-skip-browser-warning", "X-API-Key"],
        "methods": ["GET", "POST", "OPTIONS"],
        "expose_headers": ["Content-Disposition"]
    }
})

CORS(app)

def gen_order_no(session):
    today = datetime.date.today().strftime("%Y%m%d")
    prefix = f"XS{today}"
    # 统计当天已有多少单，生成 3 位流水
    count_today = session.query(func.count(Order.id)).filter(
        func.strftime("%Y%m%d", Order.created_at) == today
        if DATABASE_URL.startswith("sqlite") else
        func.to_char(Order.created_at, 'YYYYMMDD') == today  # 对 PG 生效；MySQL/SQLServer 可改用 DATE()
    ).scalar() or 0
    return f"{prefix}{count_today + 1:03d}"

@app.post("/orders")
def create_order():
    data = request.get_json(force=True)
    required = ["customer_id", "items"]
    for k in required:
        if k not in data or not data[k]:
            return jsonify({"error": f"Missing field: {k}"}), 400

    session = Session()
    try:
        order = Order(
            customer_id=data["customer_id"],
            order_date=datetime.date.fromisoformat(data.get("order_date", str(datetime.date.today()))),
            currency=data.get("currency", "CNY"),
            tax_rate=Decimal(str(data.get("tax_rate", 0))),
            remarks=data.get("remarks", "")
        )
        order.order_no = gen_order_no(session)

        items = data["items"]
        if not isinstance(items, list) or len(items) == 0:
            return jsonify({"error": "items must be a non-empty list"}), 400

        for it in items:
            for r in ["product_id","formula_id","formula_version","qty","unit_price"]:
                if r not in it:
                    return jsonify({"error": f"item missing field: {r}"}), 400
            qty = Decimal(str(it["qty"]))
            price = Decimal(str(it["unit_price"]))
            discount = Decimal(str(it.get("discount", 0)))
            tax_included = 1 if it.get("tax_included", True) else 0
            line_total = qty * price * (Decimal("1") - discount)

            oi = OrderItem(
                product_id=it["product_id"],
                formula_id=it["formula_id"],
                formula_version=it["formula_version"],
                spec_text=it.get("spec_text",""),
                unit=it.get("unit","pcs"),
                qty=qty,
                unit_price=price,
                discount=discount,
                tax_included=tax_included,
                line_total=line_total,
                notes=it.get("notes","")
            )
            order.items.append(oi)

        session.add(order)
        session.commit()

        # 汇总（可选：返回含税/不含税分开的小计）
        subtotal = sum([i.line_total for i in order.items]) if order.items else Decimal("0")
        tax_amount = subtotal * order.tax_rate
        grand_total = subtotal + tax_amount

        return jsonify({
            "order_id": order.id,
            "order_no": order.order_no,
            "customer_id": order.customer_id,
            "order_date": str(order.order_date),
            "currency": order.currency,
            "tax_rate": float(order.tax_rate),
            "subtotal": float(subtotal),
            "tax_amount": float(tax_amount),
            "grand_total": float(grand_total),
            "items": [{
                "id": i.id, "product_id": i.product_id, "formula_id": i.formula_id,
                "formula_version": i.formula_version, "spec_text": i.spec_text,
                "unit": i.unit, "qty": float(i.qty), "unit_price": float(i.unit_price),
                "discount": float(i.discount), "tax_included": bool(i.tax_included),
                "line_total": float(i.line_total)
            } for i in order.items]
        }), 201
    except Exception as e:
        session.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@app.get("/orders/<int:oid>")
def get_order(oid):
    session = Session()
    try:
        order = session.get(Order, oid)
        if not order:
            return jsonify({"error":"not found"}), 404
        return jsonify({
            "order_id": order.id,
            "order_no": order.order_no,
            "customer_id": order.customer_id,
            "order_date": str(order.order_date),
            "items": [{"id":i.id,"product_id":i.product_id,"qty":float(i.qty),
                       "unit_price":float(i.unit_price),"line_total":float(i.line_total)} for i in order.items]
        })
    finally:
        session.close()
        
@app.get("/export/orders.csv")
def export_orders_csv():
    session = Session()
    try:
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "order_id","order_no","customer_id","order_date",
            "currency","tax_rate","subtotal","tax_amount","grand_total","created_at"
        ])
        orders = session.query(Order).all()
        for o in orders:
            subtotal = sum([i.line_total for i in o.items]) if o.items else Decimal("0")
            tax_amount = subtotal * o.tax_rate
            grand_total = subtotal + tax_amount
            writer.writerow([
                o.id, o.order_no, o.customer_id, o.order_date,
                o.currency, float(o.tax_rate),
                float(subtotal), float(tax_amount), float(grand_total), o.created_at
            ])
        data = output.getvalue()
        return Response(
            data, mimetype="text/csv",
            headers={"Content-Disposition": "attachment; filename=orders.csv"}
        )
    finally:
        session.close()


@app.get("/export/order_items.csv")
def export_order_items_csv():
    session = Session()
    try:
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "item_id","order_id","product_id","formula_id","formula_version",
            "spec_text","unit","qty","unit_price","discount","tax_included",
            "line_total","notes"
        ])
        items = session.query(OrderItem).all()
        for i in items:
            writer.writerow([
                i.id, i.order_id, i.product_id, i.formula_id, i.formula_version,
                i.spec_text, i.unit, float(i.qty), float(i.unit_price),
                float(i.discount), bool(i.tax_included), float(i.line_total), i.notes
            ])
        data = output.getvalue()
        return Response(
            data, mimetype="text/csv",
            headers={"Content-Disposition": "attachment; filename=order_items.csv"}
        )
    finally:
        session.close()


@app.get("/orders")
def list_orders():
    session = Session()
    try:
        rows = session.query(Order).order_by(Order.id.desc()).all()
        return jsonify([{
            "order_id": o.id,
            "order_no": o.order_no,
            "customer_id": o.customer_id,
            "order_date": str(o.order_date),
            "items_count": len(o.items)
        } for o in rows])
    finally:
        session.close()

from decimal import Decimal
from flask import Response, render_template
import pdfkit

WKHTMLTOPDF = r"C:\Program Files\wkhtmltopdf\bin\wkhtmltopdf.exe"  # 按你的实际路径
config = pdfkit.configuration(wkhtmltopdf=WKHTMLTOPDF)

@app.get("/print/order/<int:oid>.pdf")
def print_order_pdf(oid):
    session = Session()
    try:
        o = session.get(Order, oid)
        if not o:
            return "not found", 404

        subtotal = sum([i.line_total for i in o.items]) if o.items else Decimal("0")
        tax_amount = subtotal * o.tax_rate
        grand_total = subtotal + tax_amount

        html = render_template(
            "order_print.html",
            order=o,
            subtotal=float(subtotal),
            tax_amount=float(tax_amount),
            grand_total=float(grand_total),
        )
        pdf = pdfkit.from_string(
            html, False, configuration=config,
            options={"encoding": "utf-8", "enable-local-file-access": ""}
        )
        return Response(
            pdf, mimetype="application/pdf",
            headers={"Content-Disposition": f"inline; filename=order_{o.order_no}.pdf"}
        )
    finally:
        session.close()

@app.post("/mfg/preview")
def mfg_preview():
    """
    body: {
      "items":[
        {"product_id":"25079","formula_id":"F-MEO-30","formula_version":"3.0","plan_kg": 10.5},
        ...
      ]
    }
    """
    data = request.get_json(force=True)
    items = data.get("items") or []
    if not items:
        return jsonify({"error": "items empty"}), 400

    session = Session()
    try:
        # 1) 找到相关配方头
        req_map = {}  # material_id -> required qty
        for it in items:
            pid = it.get("product_id")
            code = it.get("formula_id")
            ver  = it.get("formula_version")
            plan_kg = Decimal(str(it.get("plan_kg", 0) or 0))

            hdr = session.query(FormulaHeader).filter_by(product_id=pid, code=code, version=ver).first()
            if not hdr:
                return jsonify({"error": f"配方不存在: {pid} / {code} / {ver}"}), 400

            # 2) 累计原料需求 = plan_kg * qty_per_kg
            for fi in session.query(FormulaItem).filter_by(hdr_id=hdr.id).all():
                need = plan_kg * fi.qty_per_kg
                req_map[fi.material_id] = req_map.get(fi.material_id, Decimal("0")) + need

        # 3) 合并库存可用量
        result = []
        mat_ids = list(req_map.keys())
        inv_rows = session.query(Inventory).filter(Inventory.material_id.in_(mat_ids)).all()
        inv_index = {}
        for inv in inv_rows:
            d = inv_index.setdefault(inv.material_id, {"stock": Decimal("0"), "reserved": Decimal("0")})
            d["stock"] += inv.qty
            d["reserved"] += inv.reserved

        for mid in mat_ids:
            mat = session.get(Material, mid)
            need = req_map[mid]
            inv = inv_index.get(mid, {"stock": Decimal("0"), "reserved": Decimal("0")})
            available = inv["stock"] - inv["reserved"]
            shortage = max(need - available, Decimal("0"))
            result.append({
                "material_no": mat.mat_no,
                "material_name": mat.name,
                "uom": mat.uom,
                "required": float(need),
                "stock": float(inv["stock"]),
                "reserved": float(inv["reserved"]),
                "available": float(available),
                "shortage": float(shortage),
            })

        # 排序：缺料优先显示
        result.sort(key=lambda x: (x["shortage"]<=0, x["material_no"]))
        return jsonify({"materials": result})
    finally:
        session.close()
        
@app.post("/mfg/commit")
def mfg_commit():
    """
    body: {
      "order_id": 22,              # 可选：来源销售订单 ID
      "items":[
        {"product_id":"25079","formula_id":"F-MEO-30","formula_version":"3.0","plan_kg": 0.02}
      ]
    }
    """
    data = request.get_json(force=True)
    items = data.get("items") or []
    if not items:
        return jsonify({"error":"items empty"}), 400

    session = Session()
    try:
        # 计算所有原料需求（与 /mfg/preview 相同思路）
        from decimal import Decimal
        req_map = {}
        for it in items:
            pid = it.get("product_id")
            code = it.get("formula_id")
            ver  = it.get("formula_version")
            plan_kg = Decimal(str(it.get("plan_kg", 0) or 0))

            hdr = session.query(FormulaHeader).filter_by(
                product_id=pid, code=code, version=ver
            ).first()
            if not hdr:
                session.rollback()
                return jsonify({"error": f"配方不存在: {pid} / {code} / {ver}"}), 400

            for fi in session.query(FormulaItem).filter_by(hdr_id=hdr.id).all():
                need = plan_kg * fi.qty_per_kg
                req_map[fi.material_id] = req_map.get(fi.material_id, Decimal("0")) + need

        # 检查库存是否足够
        mat_ids = list(req_map.keys())
        inv_rows = session.query(Inventory).filter(Inventory.material_id.in_(mat_ids)).all()
        inv_index = {}
        for inv in inv_rows:
            d = inv_index.setdefault(inv.material_id, {"stock": Decimal("0"), "reserved": Decimal("0")})
            d["stock"] += inv.qty
            d["reserved"] += inv.reserved

        shortages = []
        for mid, need in req_map.items():
            inv = inv_index.get(mid, {"stock": Decimal("0"), "reserved": Decimal("0")})
            available = inv["stock"] - inv["reserved"]
            if available < need:
                mat = session.get(Material, mid)
                shortages.append({
                    "material_no": mat.mat_no,
                    "material_name": mat.name,
                    "need": float(need),
                    "available": float(available),
                    "shortage": float(need - available)
                })

        if shortages:
            session.rollback()
            return jsonify({"error":"库存不足，无法预留", "shortages": shortages}), 409

        # 创建预留单，并把 reserved 加上
        hdr = MfgReserveHdr(source_order_id=data.get("order_id"))
        session.add(hdr); session.flush()

        result_lines = []
        for mid, need in req_map.items():
            # 更新库存预留
            inv = session.query(Inventory).filter(Inventory.material_id==mid).first()
            if not inv:
                inv = Inventory(material_id=mid, qty=Decimal("0"), reserved=Decimal("0"))
                session.add(inv); session.flush()
            inv.reserved = (inv.reserved or Decimal("0")) + need

            line = MfgReserveLine(hdr_id=hdr.id, material_id=mid, qty=need)
            session.add(line); session.flush()

            mat = session.get(Material, mid)
            result_lines.append({
                "material_no": mat.mat_no,
                "material_name": mat.name,
                "qty": float(need)
            })

        session.commit()
        return jsonify({
            "reserve_id": hdr.id,
            "status": "reserved",
            "lines": result_lines
        })
    except Exception as e:
        session.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()

@app.post("/mfg/cancel")
def mfg_cancel():
    """
    body: { "reserve_id": 1 }
    """
    data = request.get_json(force=True)
    rid = data.get("reserve_id")
    if not rid:
        return jsonify({"error":"reserve_id required"}), 400

    session = Session()
    try:
        hdr = session.get(MfgReserveHdr, rid)
        if not hdr:
            return jsonify({"error":"reserve not found"}), 404
        if hdr.status == "released":
            return jsonify({"error":"already released"}), 400

        lines = session.query(MfgReserveLine).filter_by(hdr_id=hdr.id).all()
        for ln in lines:
            inv = session.query(Inventory).filter(Inventory.material_id==ln.material_id).first()
            if not inv:
                continue
            inv.reserved = (inv.reserved or 0) - ln.qty
            if inv.reserved < 0:
                inv.reserved = 0

        hdr.status = "released"
        session.commit()
        return jsonify({"reserve_id": hdr.id, "status": "released"})
    except Exception as e:
        session.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        session.close()



        
def seed_demo_mfg_data(session):
    """仅初始化一次的示例数据；已有数据则跳过"""
    if session.query(Material).count() > 0:
        return

    # 原料
    m1 = Material(mat_no="M101", name="基础油")
    m2 = Material(mat_no="M102", name="香精A")
    m3 = Material(mat_no="M103", name="助剂B")
    session.add_all([m1, m2, m3]); session.flush()

    # 配方：F-MEO-30 / 3.0（对应你前端示例里的默认配方）
    fh = FormulaHeader(product_id="25079", code="F-MEO-30", version="3.0", frozen=1, yield_rate=Decimal("1.0"))
    session.add(fh); session.flush()
    session.add_all([
        FormulaItem(hdr_id=fh.id, material_id=m1.id, qty_per_kg=Decimal("0.980")),  # 980g 基础油 / kg 成品
        FormulaItem(hdr_id=fh.id, material_id=m2.id, qty_per_kg=Decimal("0.018")),  # 18g 香精
        FormulaItem(hdr_id=fh.id, material_id=m3.id, qty_per_kg=Decimal("0.002")),  # 2g 助剂
    ])

    # 库存：给点示例库存
    session.add_all([
        Inventory(material_id=m1.id, qty=Decimal("50.0"), reserved=Decimal("5.0")),  # 可用 45 kg
        Inventory(material_id=m2.id, qty=Decimal("1.5"), reserved=Decimal("0.1")),   # 可用 1.4 kg
        Inventory(material_id=m3.id, qty=Decimal("0.2"), reserved=Decimal("0.0")),   # 可用 0.2 kg
    ])
    session.commit()

# 建表后插一次种子
Base.metadata.create_all(engine)
with Session() as s:
    seed_demo_mfg_data(s)




if __name__ == "__main__":
      app.run(host="0.0.0.0", port=5000, debug=True)

