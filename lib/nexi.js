// Shared helpers for Nexi XPay "Pagamento semplice" (Alias + MAC key).
// - saveOrder / loadOrder: the order (products, amounts, customer email) is stored server-side when the payment starts,
//   so the confirmation email never trusts amounts coming from the browser. Uses the Vercel KV / Upstash REST API
//   (env KV_REST_API_URL, KV_REST_API_TOKEN).
// - verifyReturn: checks the MAC Nexi puts on the return (and on the server notification).
const crypto = require("crypto");

async function kv(cmd) {
  const url = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error("KV is not configured");
  const r = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error("KV error: " + (j.error || r.status));
  return j.result;
}
const KEY = (codTrans) => "nexi:order:" + codTrans;
const saveOrder = (codTrans, order) => kv(["SET", KEY(codTrans), JSON.stringify(order), "EX", 60 * 60 * 24 * 30]);
async function loadOrder(codTrans) {
  const v = await kv(["GET", KEY(codTrans)]);
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}

// p = { codTrans, esito, importo, divisa, data, orario, codAut, mac }
function verifyReturn(p) {
  const key = process.env.NEXI_MAC_KEY;
  if (!key) return { macValid: false, ok: false, error: "Nexi is not configured" };
  const s = (k) => String(p && p[k] != null ? p[k] : "");
  if (!s("mac") || !s("codTrans")) return { macValid: false, ok: false, error: "Missing Nexi parameters" };
  const str = "codTrans=" + s("codTrans") + "esito=" + s("esito") + "importo=" + s("importo") + "divisa=" + s("divisa") + "data=" + s("data") + "orario=" + s("orario") + "codAut=" + s("codAut") + key;
  const expect = crypto.createHash("sha1").update(str).digest("hex");
  const given = s("mac").toLowerCase();
  const macValid = expect.length === given.length && crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(given));
  return { macValid, ok: macValid && s("esito") === "OK", esito: s("esito") };
}

// Verified Nexi payment + stored order -> same shape as a Stripe session + line items (used by send-confirmation).
async function paidOrder(p, f) {
  const v = verifyReturn(p);
  if (!v.ok) return null;
  if (!/^[A-Za-z0-9]{1,30}$/.test(String(p.codTrans))) return null;
  const o = await loadOrder(String(p.codTrans));
  if (!o || String(p.importo) !== String(o.total) || String(p.divisa || "EUR") !== "EUR") return null;
  let email = o.email || "";
  if (!email && f && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(f.email || ""))) email = String(f.email).slice(0, 200);
  const created = Math.floor(Date.now() / 1000);
  const s = {
    id: "nx_" + p.codTrans, client_reference_id: o.ref, metadata: { reference: o.ref, paper: "", provider: "nexi", nexi_order: p.codTrans, nexi_auth: String(p.codAut || "") },
    amount_total: o.total, amount_subtotal: o.total, currency: "eur", payment_status: "paid", customer_email: email,
    customer_details: { email, name: null }, created,
  };
  const li = { data: o.lines.map(x => ({ description: x.name, quantity: x.quantity || 1, amount_total: x.amount * (x.quantity || 1) })) };
  return { s, li, order: o };
}
module.exports = { saveOrder, loadOrder, verifyReturn, paidOrder };
