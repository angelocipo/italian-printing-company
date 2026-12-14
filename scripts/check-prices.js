#!/usr/bin/env node
// Controllo prezzi VIP Studio PRIMA di caricare su GitHub:  node scripts/check-prices.js
//
// 1. Ogni prodotto che una pagina manda al checkout (paper: '...') deve esistere nel listino
//    server (PAPERS in api/create-checkout-session.js). Prima un prodotto dimenticato veniva
//    incassato a € 0,50; ora darebbe errore al cliente: meglio scoprirlo qui.
// 2. Per ogni prodotto con prezzo prima/dopo (PAP {b, a} nella pagina), il prezzo mostrato deve
//    coincidere con quello che Stripe incassa (before / after in centesimi).
// Esce con codice 1 se trova un problema.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const { PAPERS } = require(path.join(ROOT, 'api', 'create-checkout-session.js'));
const has = (k) => Object.prototype.hasOwnProperty.call(PAPERS, k);
// Prodotti gestiti con un ramo dedicato nel checkout (listino proprio, non in PAPERS).
const SPECIAL = new Set(['bc', 'backdrop', 'a4f', 'photobook', 'a6f']);

// Legge le dichiarazioni "var X=...;" degli script inline (senza eseguire l'interfaccia).
function pageVars(html) {
  const src = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((x) => x[1]).join('\n');
  const ctx = vm.createContext({ Date, Math, Object, Array, String, Number, parseInt, parseFloat, JSON });
  const re = /(^|[;\n{}])\s*var ([A-Z][A-Z0-9_]*)\s*=/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[1].length;
    let i = src.indexOf('=', start) + 1, depth = 0, str = null;
    for (; i < src.length; i++) {
      const c = src[i];
      if (str) { if (c === '\\') { i++; continue; } if (c === str) str = null; continue; }
      if (c === '"' || c === "'" || c === '`') { str = c; continue; }
      if ('{[('.includes(c)) depth++;
      else if ('}])'.includes(c)) { if (depth === 0) break; depth--; }
      else if ((c === ';' || c === ',') && depth === 0) break;
    }
    try { vm.runInContext(`var ${m[2]}=${src.slice(src.indexOf('=', start) + 1, i)};`, ctx, { timeout: 200 }); } catch (e) { /* dipende dalla pagina */ }
    re.lastIndex = i;
  }
  return ctx;
}

const problems = [];
const notes = [];
let compared = 0;

for (const file of fs.readdirSync(ROOT).filter((f) => /^vip-studio.*\.html$/.test(f) && !f.endsWith('.dc.html')).sort()) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (!/create-checkout-session/.test(html)) continue;
  const v = pageVars(html);
  const PAP = v.PAP && typeof v.PAP === 'object' ? v.PAP : null;

  // Quali chiavi prodotto arrivano al server da questa pagina.
  // Tutte le chiavi scritte tra apici nell'espressione paper: … (anche paper: cond ? 'a' : 'b').
  const literals = [...html.matchAll(/paper:\s*([^,}]*)/g)].filter((x) => !x[1].includes('+')).flatMap((x) => [...x[1].matchAll(/'([\w-]+)'/g)].map((y) => y[1]));
  const prefixed = /paper:\s*\(MODE\(\)\s*===\s*'2k'\s*\?\s*'q'\s*:\s*'r'\)\s*\+\s*k/.test(html);
  const sendsK = /paper:\s*k\b/.test(html);
  const sent = new Map(); // chiave server → chiave PAP della pagina (o null)
  literals.forEach((k) => sent.set(k, PAP && PAP[k] ? k : null));
  if (PAP && (sendsK || prefixed)) Object.keys(PAP).forEach((k) => {
    if (prefixed) { sent.set('r' + k, k); sent.set('q' + k, null); } else sent.set(k, k);
  });
  if (!sent.size) { notes.push(`${file}: carrello con listino proprio (non controllato qui)`); continue; }

  for (const [key, papKey] of sent) {
    if (SPECIAL.has(key)) continue;
    if (!has(key) && !/^ms[0-9]$/.test(key)) {
      problems.push(`${file}: il prodotto "${key}" NON esiste nel listino server → il cliente riceverebbe un errore al pagamento`);
      continue;
    }
    const srv = PAPERS[key] || PAPERS.am8;
    const p = papKey ? PAP[papKey] : null;
    if (!p || typeof p.b !== 'number') continue;
    compared++;
    const chk = (pageEur, cents, label) => {
      if (cents == null || pageEur == null) return;
      if (Math.abs(Math.round(pageEur * 100) - cents) > 1) problems.push(`${file} [${key}] prezzo ${label}: pagina € ${pageEur.toFixed(2)} ≠ checkout € ${(cents / 100).toFixed(2)}`);
    };
    chk(p.b, srv.before, 'prima della scadenza');
    if (typeof p.a === 'number') chk(p.a, srv.after, 'dopo la scadenza');
  }
}

console.log(`Prezzi confrontati: ${compared}`);
if (notes.length) console.log('Non controllate automaticamente:\n  ' + notes.join('\n  '));
if (problems.length) {
  console.log(`\n✗ ${problems.length} PROBLEMI:`);
  problems.forEach((p) => console.log('  - ' + p));
  process.exit(1);
}
console.log('\n✓ Tutti i prodotti delle pagine esistono nel checkout e i prezzi coincidono.');
