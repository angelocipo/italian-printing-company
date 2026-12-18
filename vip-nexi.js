/* Nexi card payment for the VIP Studio order pages.
   Adds a second button next to "Order now" (Stripe stays as it is). The Nexi button asks /api/create-checkout-session
   for a signed Nexi form and submits it; when Nexi sends the customer back, the page asks /api/send-confirmation
   (which checks Nexi's signature on the server) to send the confirmation emails. */
(function () {
  var q = new URLSearchParams(location.search);
  var PAGE = location.pathname.split('/').pop() || 'vip-studio.html';
  var nx = false, clicking = false, timer = null;
  /* Stripe button temporarily hidden on these pages (only Nexi is offered). To bring Stripe back, set this to /^$/ (matches nothing). */
  var STRIPE_OFF = /^vip-studio-constanza/.test(PAGE);

  function savedFields(ref) {
    var f = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^ipc_vip.*_paid$/.test(k)) {
          var v = JSON.parse(localStorage.getItem(k) || '{}');
          if (v && v.ref === ref && v.f) { f = v.f; break; }
        }
      }
    } catch (e) {}
    return f;
  }

  /* ---- return from Nexi ---- */
  if (q.get('paid') === '1' && q.get('provider') === 'nexi' && q.get('codTrans')) {
    if (q.get('esito') !== 'OK') { location.replace(location.pathname + '?canceled=1'); return; }
    var p = {};
    ['codTrans', 'esito', 'importo', 'divisa', 'data', 'orario', 'codAut', 'mac'].forEach(function (k) { p[k] = q.get(k) || ''; });
    var key = 'ipc_conf_nx_' + p.codTrans, first = true;
    try { if (localStorage.getItem(key)) first = false; else localStorage.setItem(key, String(Date.now())); } catch (e) {}
    if (first) {
      var sf = savedFields(q.get('ref') || '');
      fetch('/api/send-confirmation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nexi: p, page: PAGE, f: { hotel: sf.hotel || '', shipping: sf.shipping || '', guest: sf.venue_contact || '', guestPhone: sf.venue_phone || '', deadline: sf.deadline || '', delivery: sf.delivery || '' } })
      }).then(function (r) { if (!r.ok) throw new Error('x'); }).catch(function () { try { localStorage.removeItem(key); } catch (e) {} });
    }
    try { history.replaceState(history.state, '', location.pathname + '?paid=1&ref=' + encodeURIComponent(q.get('ref') || '')); } catch (e) {}
  }

  /* ---- Nexi button ---- */
  var sb = [].slice.call(document.querySelectorAll('button[type=submit]')).filter(function (b) { return /order now|commander/i.test(b.textContent); })[0];
  if (!sb) return;
  var nb = sb.cloneNode(false);
  nb.type = 'button'; nb.removeAttribute('id'); nb.removeAttribute('disabled');
  nb.textContent = /commander/i.test(sb.textContent) ? 'Commander avec Nexi' : 'Order now with Nexi';
  if (!STRIPE_OFF) {
    nb.style.marginTop = '10px';
    nb.style.background = '#fff'; nb.style.color = '#0071e3'; nb.style.border = '1.5px solid #0071e3';
  }
  sb.parentNode.insertBefore(nb, sb.nextSibling);
  if (STRIPE_OFF) sb.style.display = 'none';
  [].slice.call(sb.parentNode.querySelectorAll('p')).forEach(function (el) { if (/Secure payment with Stripe\./.test(el.textContent) && !el.children.length) el.textContent = el.textContent.replace('Stripe.', STRIPE_OFF ? 'Nexi.' : 'Stripe or Nexi.'); });
  sb.addEventListener('click', function () { if (!clicking) nx = false; }, true);
  nb.addEventListener('click', function () {
    nx = true; clicking = true; clearTimeout(timer); timer = setTimeout(function () { nx = false; }, 30000);
    try { sb.click(); } finally { clicking = false; }
  });

  /* Route the next payment request through Nexi, and submit Nexi's signed form instead of following a Stripe URL */
  var of = window.fetch;
  window.fetch = function (u, o) {
    if (nx && typeof u === 'string' && u.indexOf('/api/create-checkout-session') === 0 && o && typeof o.body === 'string') {
      try { var b = JSON.parse(o.body); b.provider = 'nexi'; o = Object.assign({}, o, { body: JSON.stringify(b) }); } catch (e) {}
      nx = false;
      return of.call(this, u, o).then(function (r) {
        return r.clone().json().then(function (d) {
          if (d && d.form) {
            var f = document.createElement('form'); f.method = 'POST'; f.action = d.form.action; f.acceptCharset = 'ISO-8859-1';
            Object.keys(d.form.fields).forEach(function (k) { var i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = d.form.fields[k]; f.appendChild(i); });
            document.body.appendChild(f); f.submit();
            return new Promise(function () {});
          }
          return r;
        }).catch(function () { return r; });
      });
    }
    return of.apply(this, arguments);
  };
})();
