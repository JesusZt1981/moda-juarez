// WOMAN 656 · Conexión con el ERP NORTH.
// 1) Precios y existencias por talla vienen del ERP (si el ERP no responde, se queda el catálogo de Supabase).
// 2) Cada «Pedir por WhatsApp» crea una cotización en Ventas del ERP con una referencia que también va en el
//    mensaje de WhatsApp, para encontrar el pedido. El mensaje se abre aunque el ERP no responda.
(() => {
  const ERP = { api: 'https://erp-north-beta-api-nnaa.onrender.com/api', slug: 'woman656' };
  const CACHE_KEY = 'woman656_erp_catalog_v1';
  let erpItems = null;

  const norm = s => String(s || '').trim().toUpperCase();
  const money = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);

  async function fetchCatalog() {
    const res = await fetch(`${ERP.api}/storefront/${ERP.slug}/catalog`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`ERP ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body?.items)) throw new Error('Respuesta del ERP sin productos');
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items: body.items })) } catch (_) {}
    return body.items;
  }

  /** Aplica al catálogo de la tienda el precio y la existencia por talla del ERP. */
  function overlay(items) {
    if (typeof state === 'undefined' || !Array.isArray(state.products) || !items?.length) return false;
    const byModel = new Map();
    for (const it of items) { const k = norm(it.model); if (!byModel.has(k)) byModel.set(k, []); byModel.get(k).push(it) }
    let touched = 0;
    for (const p of state.products) {
      const family = byModel.get(norm(p.sku));
      if (!family) continue;
      const stock = {};
      for (const v of family) { const size = norm(v.size) || 'UNITALLA'; stock[size] = (stock[size] || 0) + (Number(v.available) || 0) }
      const prices = family.map(v => Number(v.price) || 0).filter(n => n > 0);
      if (prices.length) p.price = Math.min(...prices);
      p.stock = stock;
      p.sizes = Object.keys(stock).filter(size => stock[size] > 0);
      p.variants = family.map(v => ({ id: v.sku, size: norm(v.size) || 'UNITALLA', color: v.color || null, quantity: Number(v.available) || 0 }));
      p.totalStock = Object.values(stock).reduce((a, b) => a + b, 0);
      p.erpSource = true;
      touched++;
    }
    if (touched) {
      try { fillCategoryFilter(); syncPriceFilterToCatalog(); applyFilters() } catch (_) {}
    }
    return touched > 0;
  }

  async function refreshFromErp() {
    try { erpItems = await fetchCatalog(); overlay(erpItems) }
    catch (err) {
      console.warn('WOMAN 656 · ERP no disponible, se usa el catálogo de la tienda:', err?.message || err);
      try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c?.items && Date.now() - c.at < 30 * 60 * 1000) { erpItems = c.items; overlay(erpItems) } } catch (_) {}
    }
  }

  // Después de cada carga del catálogo de la tienda, se aplican los datos del ERP.
  if (typeof loadCatalogFromSupabase === 'function') {
    const original = loadCatalogFromSupabase;
    // eslint-disable-next-line no-global-assign
    loadCatalogFromSupabase = async function () { const r = await original.apply(this, arguments); await refreshFromErp(); return r };
  }

  /** SKU del ERP para una prenda del carrito (modelo + talla). */
  function erpSku(item) {
    const fam = (erpItems || []).filter(v => norm(v.model) === norm(item.sku));
    return (fam.find(v => norm(v.size) === norm(item.size)) || fam[0] || {}).sku || null;
  }

  const ref = () => 'W' + Date.now().toString(36).slice(-4).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

  /** Igual que el envío original por WhatsApp, más el registro del pedido en el ERP con una referencia. */
  function sendWhatsAppWithErp() {
    if (!state.cart.length) { alert('Tu carrito está vacío.'); return }
    const subtotal = calculateSubtotal();
    const discount = calculateDiscount();
    const total = Math.max(0, subtotal - discount);
    const code = ref();
    const lines = state.cart.map(item => `• ${item.name} | ${item.sku} | Talla ${item.size} | x${item.qty} | ${money(item.price * item.qty)}`);
    const storeName = (STORE_CONFIG.storeName || 'WOMAN 656').trim();
    const message = [
      `Hola ${storeName}, quiero hacer este pedido:`, '', ...lines, '',
      `Subtotal: ${money(subtotal)}`, discount > 0 ? `Descuento: -${money(discount)}` : null, `TOTAL: ${money(total)}`, '',
      `Zona de entrega en Ciudad Juárez (C.P.): ${$('postalCode').value || 'Por acordar'}`,
      `Referencia del pedido: ${code}`,
    ].filter(Boolean).join('\n');

    const items = state.cart.map(item => ({ sku: erpSku(item), quantity: Number(item.qty) || 1 })).filter(x => x.sku);
    if (items.length) {
      const note = discount > 0 ? `Descuento en tienda ${money(discount)}. C.P. ${$('postalCode').value || 'por acordar'}.` : `C.P. ${$('postalCode').value || 'por acordar'}.`;
      fetch(`${ERP.api}/storefront/${ERP.slug}/orders`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, ref: code, note }) })
        .catch(err => console.warn('WOMAN 656 · el pedido no llegó al ERP:', err?.message || err));
    }
    try {
      const attribution = currentAttribution();
      trackMarketingEvent('InitiateCheckout', { value: total, custom_data: { items: state.cart.length, channel: 'whatsapp' } });
      submitBot('/api/leads', { source: 'storefront_whatsapp', message: `Carrito con ${state.cart.length} producto(s); total ${money(total)} · ${code}`, attribution });
    } catch (_) {}
    window.open(`https://wa.me/${STORE_CONFIG.whatsapp}?text=${encodeURIComponent(message)}`, '_blank');
  }

  function bind() { const b = document.getElementById('whatsappBtn'); if (b) b.onclick = sendWhatsAppWithErp }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  window.W656Erp = { refreshFromErp, overlay, erpSku, config: ERP };
})();
