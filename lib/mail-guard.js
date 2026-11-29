// Limiti per i moduli anonimi (preventivi, ordini VIP Studio) che mandano email con Resend.
//
// 1. Chiave Resend separata: se su Vercel esiste RESEND_FORMS_API_KEY, i moduli anonimi usano quella
//    e non possono consumare la quota delle conferme d'ordine pagate (RESEND_API_KEY).
// 2. Limite per IP e per destinatario. È in memoria: vale per ogni istanza della funzione, quindi
//    rallenta gli abusi ma non è un blocco assoluto. Per un limite garantito aggiungere una regola
//    "Rate Limit" nel Firewall di Vercel su /api/order-email e /api/quote-request.
// 3. Chiavi di idempotenza stabili: la stessa richiesta ripetuta non genera email nuove (Resend 24 h).
const crypto = require("crypto");

const formsKey = () => process.env.RESEND_FORMS_API_KEY || process.env.RESEND_API_KEY;

const hits = new Map();
// true = richiesta consentita. max richieste per finestra windowMs, per chiave.
function allow(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) { for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k); }
  return true;
}

function clientIp(req) {
  const h = (req && req.headers) || {};
  return String(h["x-real-ip"] || String(h["x-forwarded-for"] || "").split(",")[0] || "").trim() || "unknown";
}

// Impronta breve di un contenuto, per chiavi di idempotenza che non cambiano a ogni invio.
const digest = (v) => crypto.createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 24);

const SITE_ORIGIN = /^https:\/\/(www\.)?italianprintingcompany\.com$/;

module.exports = { formsKey, allow, clientIp, digest, SITE_ORIGIN };
