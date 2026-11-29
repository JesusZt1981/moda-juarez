// WOMAN 656 · Estadísticas ampliadas (panel ADMIN).
// Usa solo las funciones ADMIN que ya existen en Supabase (admin_store_stats y admin_size_interest) y el catálogo:
// comparación contra el periodo anterior, días sin visitas en 0 con gráfica, origen con nombres claros,
// pedidos por WhatsApp, productos con existencia y tallas que se piden y no hay. No cambia la base de datos.
(() => {
  const TZ = 'America/Ciudad_Juarez';
  const SITE = 'https://woman656.com/';
  const SOURCE_LABELS = {
    direct: 'Directo (sin rastro: enlace escrito, WhatsApp o apps)',
    whatsapp: 'WhatsApp (enlace etiquetado)',
    whatsapp_estado: 'Estado de WhatsApp',
    instagram_bio: 'Bio de Instagram',
    instagram: 'Instagram',
    ig: 'Instagram',
    facebook: 'Facebook',
    fb: 'Facebook',
    meta: 'Anuncios de Meta',
    google: 'Google',
    referral: 'Otra página web',
    qr: 'Código QR',
  };
  const LINKS = [
    ['whatsapp', 'Mensajes y grupos de WhatsApp'],
    ['whatsapp_estado', 'Estados de WhatsApp'],
    ['instagram_bio', 'Bio de Instagram'],
    ['facebook_pagina', 'Página de Facebook'],
    ['qr', 'Código QR (bolsas, tarjetas)'],
  ];
  const sourceLabel = s => SOURCE_LABELS[String(s || '').toLowerCase()] || String(s || 'Sin dato');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = v => Number(v) || 0;

  /** Fecha AAAA-MM-DD en Ciudad Juárez, desplazada n días. */
  function dayKey(offset = 0, from = new Date()) {
    const d = new Date(from.getTime() + offset * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
  function rangeDays(days, from) {
    const out = [];
    for (let i = days - 1; i >= 0; i--) out.push(dayKey(-i, from));
    return out;
  }
  const ADDITIVE = { sessions: 'sessions', views: 'product_views', carts: 'add_to_cart', orders: 'begin_checkout', pages: 'page_views' };

  /**
   * cur = admin_store_stats(días), both = admin_store_stats(2×días): el periodo anterior es la resta.
   * sizes = admin_size_interest(días); stock = existencias por SKU y talla.
   */
  function compute(cur, both, sizes = [], stock = [], days = 30, now = new Date()) {
    const current = {}, previous = {};
    for (const [k, f] of Object.entries(ADDITIVE)) { current[k] = num(cur?.[f]); previous[k] = both ? Math.max(0, num(both[f]) - current[k]) : null }
    const byDate = new Map((cur?.daily || []).map(d => [String(d.date).slice(0, 10), d]));
    const daily = rangeDays(days, now).map(date => { const d = byDate.get(date) || {}; return { date, visitors: num(d.visitors), sessions: num(d.sessions), pages: num(d.page_views) } });
    // El mismo canal con otro nombre («ig» e «instagram») se suma en una sola fila.
    const merged = new Map();
    for (const x of cur?.traffic_sources || []) {
      const label = sourceLabel(x.source), m = merged.get(label);
      if (m) { m.visitors += num(x.visitors); m.sessions += num(x.sessions); m.orders += num(x.checkouts); m.purchases += num(x.purchases); }
      else merged.set(label, { source: x.source, label, visitors: num(x.visitors), sessions: num(x.sessions), orders: num(x.checkouts), purchases: num(x.purchases) });
    }
    const sources = [...merged.values()].sort((a, b) => b.visitors - a.visitors);
    const bySku = new Map(stock.map(p => [p.sku, p]));
    const topProducts = (cur?.top_products || []).map(x => { const info = bySku.get(x.sku); return { sku: x.sku, name: x.name || info?.name || '—', views: num(x.views), likes: num(x.likes), carts: num(x.carts), stock: info ? info.stock : null } });
    const sizeDemand = (sizes || []).map(x => {
      const size = String(x.size || '').trim().toUpperCase();
      const info = bySku.get(x.product_sku);
      const st = info && size ? info.sizes?.[size] : undefined;
      return { sku: x.product_sku, name: x.product_name || info?.name || '—', size: size || 'Sin talla', views: num(x.product_views), picks: num(x.size_selections), carts: num(x.add_to_cart), stock: st ?? null };
    }).filter(x => x.size !== 'Sin talla' && (x.picks || x.carts))
      .sort((a, b) => (b.stock === 0) - (a.stock === 0) || (b.picks + b.carts) - (a.picks + a.carts)).slice(0, 30);
    return { days, current, previous, daily, sources, topProducts, sizeDemand };
  }

  // ---------- Pantalla ----------
  function change(curr, prev) {
    if (prev === null) return '';
    if (!prev && !curr) return '<small class="sp-flat">sin cambio</small>';
    if (!prev) return '<small class="sp-up">nuevo</small>';
    const p = Math.round((curr - prev) / prev * 100);
    return p === 0 ? '<small class="sp-flat">igual</small>' : `<small class="${p > 0 ? 'sp-up' : 'sp-down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</small>`;
  }
  function chart(daily) {
    const w = 720, h = 170, pad = 22, max = Math.max(1, ...daily.map(d => d.visitors));
    const bw = (w - pad * 2) / daily.length;
    const label = d => d.slice(8, 10) + '/' + d.slice(5, 7);
    const step = Math.ceil(daily.length / 12);
    const bars = daily.map((d, i) => {
      const bh = d.visitors / max * (h - pad * 2);
      const x = pad + i * bw, y = h - pad - bh;
      return `<g><title>${label(d.date)}: ${d.visitors} visitantes · ${d.pages} páginas</title>` +
        `<rect x="${x + bw * 0.15}" y="${d.visitors ? y : h - pad - 1}" width="${Math.max(1, bw * 0.7)}" height="${d.visitors ? bh : 1}" rx="2" class="${d.visitors ? 'sp-bar' : 'sp-bar0'}"/>` +
        (i % step === 0 ? `<text x="${x + bw / 2}" y="${h - 6}" text-anchor="middle">${label(d.date)}</text>` : '') + '</g>';
    }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" class="sp-chart" role="img" aria-label="Visitantes por día"><text x="${pad}" y="12">máx. ${max} visitantes</text>${bars}</svg>`;
  }
  function stockBadge(s) {
    if (s === null || s === undefined) return '<span class="muted">—</span>';
    if (s === 0) return '<span class="sp-badge sp-out">Agotado</span>';
    if (s === 1) return '<span class="sp-badge sp-low">1 · última pieza</span>';
    return `<span class="sp-badge sp-ok">${s}</span>`;
  }

  function render(r) {
    const host = document.getElementById('statsPlus');
    if (!host) return;
    const c = r.current, p = r.previous;
    const kpi = (label, a, b) => `<div class="card kpi"><span>${label}</span><strong>${a}</strong>${change(a, b)}${b === null ? '' : `<small class="muted"> · antes ${b}</small>`}</div>`;
    const zero = r.daily.filter(d => !d.visitors).length;
    host.innerHTML = `
      <section class="card sp-card"><h2>Resumen del periodo</h2><p class="muted">${r.previous.sessions === null ? 'Sin comparación para periodos de más de 6 meses.' : `Comparado contra los ${r.days} días anteriores.`} «Pedidos WhatsApp» cuenta cada vez que alguien tocó un botón de WhatsApp para pedir.</p>
        <div class="sp-kpis">${kpi('Sesiones', c.sessions, p.sessions)}${kpi('Vistas de producto', c.views, p.views)}${kpi('Agregados al carrito', c.carts, p.carts)}${kpi('Pedidos WhatsApp', c.orders, p.orders)}</div>
        <h3>Visitantes por día <span class="muted">· ${zero} de ${r.daily.length} días sin visitas</span></h3>${chart(r.daily)}
      </section>
      <section class="card" style="margin-top:14px"><h2>Productos con más interés y su existencia</h2><div class="table-wrap"><table class="table"><thead><tr><th>SKU</th><th>Producto</th><th>Vistas</th><th>Me encanta</th><th>Carrito</th><th>Existencia</th></tr></thead><tbody>${r.topProducts.map(x => `<tr><td>${esc(x.sku)}</td><td>${esc(x.name)}</td><td>${x.views}</td><td>${x.likes}</td><td>${x.carts}</td><td>${stockBadge(x.stock)}</td></tr>`).join('') || '<tr><td colspan="6">Sin vistas de producto en el periodo</td></tr>'}</tbody></table></div><p class="muted">Muy vistos con poca existencia: conviene reponer. Muy vistos y sin carrito: revisa precio, fotos o tallas.</p></section>
      <section class="card" style="margin-top:14px"><h2>Tallas que la gente elige</h2><div class="table-wrap"><table class="table"><thead><tr><th>SKU</th><th>Producto</th><th>Talla</th><th>Veces elegida</th><th>Carrito</th><th>Existencia de esa talla</th></tr></thead><tbody>${r.sizeDemand.map(x => `<tr><td>${esc(x.sku)}</td><td>${esc(x.name)}</td><td><b>${esc(x.size)}</b></td><td>${x.picks}</td><td>${x.carts}</td><td>${stockBadge(x.stock)}</td></tr>`).join('') || '<tr><td colspan="6">Nadie eligió talla en el periodo</td></tr>'}</tbody></table></div><p class="muted">Arriba van las tallas que eligen y están agotadas: son las que conviene comprar.</p></section>
      <section class="card" style="margin-top:14px"><h2>Enlaces etiquetados para compartir la tienda</h2><p class="muted">Usa un enlace distinto en cada lugar. En «Tráfico por origen» verás de cuál llegó cada visita, en vez de «Directo».</p><div class="sp-links">${LINKS.map(([s, l]) => { const url = `${SITE}?utm_source=${s}`; return `<div class="sp-link"><span>${esc(l)}</span><code>${esc(url)}</code><button type="button" data-copy="${esc(url)}">Copiar</button></div>` }).join('')}</div></section>`;
    host.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar' }, 1500) } catch (_) { prompt('Copia el enlace:', b.dataset.copy) }
    });
  }

  /** «Visitantes por día»: solo los días con visitas, del más reciente al más antiguo (la gráfica sí muestra todos). */
  function renderDailyTable(daily) {
    const body = document.getElementById('daily');
    if (!body) return;
    const withVisits = daily.filter(d => d.visitors || d.sessions || d.pages).slice().reverse();
    const skipped = daily.length - withVisits.length;
    body.innerHTML = (withVisits.length ? withVisits.map(d => `<tr><td>${esc(d.date)}</td><td>${d.visitors}</td><td>${d.sessions}</td><td>${d.pages}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Sin visitas en el periodo.</td></tr>')
      + (skipped && withVisits.length ? `<tr class="muted"><td colspan="4">${skipped} día(s) sin visitas no se muestran; aparecen en la gráfica.</td></tr>` : '');
  }

  async function fetchStock(sb) {
    const [{ data: products, error: pe }, { data: variants, error: ve }, { data: inv, error: ie }] = await Promise.all([
      sb.from('shop_products').select('id,sku,name'),
      sb.from('shop_product_variants').select('id,product_id,size,active'),
      sb.from('shop_inventory').select('variant_id,quantity'),
    ]);
    if (pe || ve || ie) return [];
    const qty = new Map((inv || []).map(i => [i.variant_id, num(i.quantity)]));
    return (products || []).map(p => {
      const sizes = {};
      let stock = 0;
      for (const v of (variants || []).filter(v => v.product_id === p.id && v.active !== false)) {
        const q = qty.get(v.id) ?? 0; const k = String(v.size || 'UNITALLA').toUpperCase();
        sizes[k] = (sizes[k] || 0) + q; stock += q;
      }
      return { sku: p.sku, name: p.name, stock, sizes };
    });
  }

  async function run(sb, days) {
    const host = document.getElementById('statsPlus');
    if (!host || !sb) return;
    host.innerHTML = '<div class="status">Calculando resumen…</div>';
    try {
      const d = Math.max(1, Math.min(num(days) || 30, 365));
      const [cur, both, sizes, stock] = await Promise.all([sb.rpc('admin_store_stats', { p_days: d }), d <= 182 ? sb.rpc('admin_store_stats', { p_days: d * 2 }) : Promise.resolve({ data: null }), sb.rpc('admin_size_interest', { p_days: d }), fetchStock(sb)]);
      for (const x of [cur, both]) if (x.error) throw x.error;
      const r = compute(cur.data, d <= 182 ? both.data : null, sizes.error ? [] : sizes.data, stock, d);
      render(r);
      renderDailyTable(r.daily);
    } catch (e) {
      host.innerHTML = `<div class="status" style="color:#9b4f4f">No se pudo calcular el resumen: ${esc(e.message || e)}</div>`;
    }
  }

  window.W656StatsPlus = { run, compute, sourceLabel, dayKey, renderDailyTable };
})();
