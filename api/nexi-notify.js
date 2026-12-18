// Server-to-server notice from Nexi XPay ("urlpost"): arrives even if the customer closes the browser before returning to the site.
// It verifies the MAC and emails the shop that the Nexi payment was received. The customer's order email still comes from
// /api/send-confirmation when the customer returns to the order page.
// Env vars: NEXI_MAC_KEY, RESEND_API_KEY, KV_REST_API_URL, KV_REST_API_TOKEN. Optional: MAIL_FROM.
const { verifyReturn, loadOrder } = require("../lib/nexi");
const FROM = process.env.MAIL_FROM || "Italian Printing Company <order@italianprintingcompany.com>";
const BCC = "info@italianprintingcompany.com";
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const p = Object.assign({}, req.query || {}, typeof req.body === "object" && req.body ? req.body : {});
  const v = verifyReturn(p);
  if (!v.macValid) return res.status(400).send("Invalid signature");
  if (v.esito !== "OK") return res.status(200).send("OK");
  try {
    const o = /^[A-Za-z0-9]{1,30}$/.test(String(p.codTrans)) ? await loadOrder(String(p.codTrans)) : null;
    const amount = (parseInt(p.importo, 10) / 100).toFixed(2).replace(".", ",");
    const ref = o ? o.ref : "unknown order";
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d1d1f"><p><strong>Nexi payment received</strong></p><p>Order <strong>${esc(ref)}</strong> · € ${esc(amount)} · transaction ${esc(p.codTrans)} · authorization ${esc(p.codAut)}.</p>${o ? "<p>Customer email: " + esc(o.email || "—") + "</p>" : "<p>No stored order found for this transaction: check it in the Nexi back office.</p>"}<p style="color:#6e6e73">This is Nexi's own notice. The customer's confirmation email (with DDT and invoice draft) follows when the customer returns to the order page; if it does not arrive, use this notice.</p></div>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": "nexi-notify-" + p.codTrans },
      body: JSON.stringify({ from: FROM, to: [BCC], subject: "Nexi payment received — #" + ref, html })
    });
    if (!r.ok) console.error("Nexi notify mail failed:", r.status);
  } catch (e) { console.error("Nexi notify error:", e); }
  return res.status(200).send("OK");
};
