// Pocket NYC: Stock Exchange panel (NYSE at 11 Wall Street)
(function (NY) {
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LISTS = {
    markets: [['SPY', 'S&P 500 (SPY)'], ['DIA', 'Dow Jones (DIA)'], ['QQQ', 'Nasdaq 100 (QQQ)'], ['IWM', 'Russell 2000 (IWM)'], ['GLD', 'Gold (GLD)'], ['TLT', '20+ yr Treasuries (TLT)'], ['IBIT', 'Bitcoin (IBIT)']],
    stocks: [['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['GOOGL', 'Alphabet'], ['AMZN', 'Amazon'], ['META', 'Meta'], ['TSLA', 'Tesla'], ['BRK.B', 'Berkshire Hathaway'], ['JPM', 'JPMorgan Chase'], ['V', 'Visa'], ['WMT', 'Walmart'], ['LLY', 'Eli Lilly'], ['COST', 'Costco'], ['NFLX', 'Netflix']],
    etfs: [['VOO', 'Vanguard S&P 500'], ['VTI', 'Vanguard Total Market'], ['QQQ', 'Invesco QQQ'], ['SCHD', 'Schwab Dividend'], ['VXUS', 'Vanguard International'], ['VUG', 'Vanguard Growth'], ['BND', 'Vanguard Total Bond'], ['JEPI', 'JPMorgan Equity Premium']]
  };
  const KEY = 'pocketnyc.watchlist';
  let mine = ['AAPL', 'VOO', 'NVDA'];
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (Array.isArray(s)) mine = s.filter(t => /^[A-Z.\-]{1,10}$/.test(t)); } catch (e) { }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch (e) { } };
  let tab = 'markets';
  const quotes = new Map(); // symbol -> {price, changePct, asOf}
  NY.quotes = quotes;

  // NYSE trading calendar (regular hours 9:30 AM to 4:00 PM ET)
  const HOL = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'];
  const EARLY = ['2026-11-27', '2026-12-24', '2027-11-26'];
  function status() {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
    const p = {}; for (const x of f.formatToParts(new Date())) p[x.type] = x.value;
    const day = `${p.year}-${p.month}-${p.day}`, m = (+p.hour % 24) * 60 + +p.minute;
    const close = EARLY.includes(day) ? 13 * 60 : 16 * 60;
    if (p.weekday === 'Sat' || p.weekday === 'Sun') return { open: false, txt: 'Closed for the weekend' };
    if (HOL.includes(day)) return { open: false, txt: 'Closed today for a market holiday' };
    if (m < 570) return { open: false, txt: 'Pre-market · opens 9:30 AM ET' };
    if (m >= close) return { open: false, txt: `Closed · ${close === 780 ? 'early close at 1:00 PM' : 'closed at 4:00 PM'} ET` };
    return { open: true, txt: `Open · closes ${close === 780 ? '1:00' : '4:00'} PM ET` };
  }
  NY.marketStatus = status;

  // Prices come from quotes.json, a snapshot refreshed every hour during market hours.
  let snap = null;
  const D = d => new Date(d + 'T12:00:00');
  const fmtDay = d => D(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const allSyms = () => [...new Set([...LISTS.markets, ...LISTS.stocks, ...LISTS.etfs].map(x => x[0]).concat(mine))];
  async function loadLive() {
    const r = await fetch('/api/quotes?s=' + encodeURIComponent(allSyms().sort().join(',')));
    if (!r.ok) throw 0; const j = await r.json(); if (!j.quotes || !Object.keys(j.quotes).length) throw 0; return j;
  }
  async function loadSnap() {
    try {
      let j = null;
      try { j = await loadLive(); } catch (e) { }
      if (!j) { const r = await fetch('quotes.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return; j = await r.json(); }
      snap = j; quotes.clear();
      const ses = D(snap.session);
      for (const [s, q] of Object.entries(snap.quotes || {})) {
        if ((ses - D(q.asOf)) / 864e5 <= 7) quotes.set(s, q); // skip anything older than a week
      }
      if ($('#p-stocks').classList.contains('open')) NY.renderStocks();
      if (NY.refreshMini) NY.refreshMini();
    } catch (e) { }
  }
  NY.loadQuotes = loadSnap;
  // Optional connector path (unused unless NY.STOCK_CONNECTOR is set)
  let provider = null, providerState = 'none';
  async function initProvider() {
    try {
      if (!window.claude || !window.claude.use) return;
      const mcp = await window.claude.use('mcp');
      if (!mcp || !NY.STOCK_CONNECTOR) return;
      provider = { mcp }; providerState = 'ready';
    } catch (e) { providerState = 'error'; }
  }
  async function refresh(symbols) {
    if (!provider || !NY.STOCK_CONNECTOR) return;
    for (const s of symbols) {
      try { const q = await NY.STOCK_CONNECTOR.quote(provider.mcp, s); if (q) quotes.set(s, q); } catch (e) { }
    }
    NY.renderStocks();
  }

  function row(sym, name, removable) {
    const q = quotes.get(sym);
    const px = q ? '$' + q.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
    const ch = q ? (q.changePct >= 0 ? '+' : '') + q.changePct.toFixed(2) + '%' : '—';
    const cls = !q ? '' : q.changePct >= 0 ? 'up' : 'dn';
    const old = q && snap && q.asOf !== snap.session ? ` · ${fmtDay(q.asOf)} close` : '';
    const miss = !q && snap ? (snap.live ? 'No price found' : (snap.symbols || []).includes(sym) ? 'Waiting for a fresh price' : 'Not tracked yet') : '';
    const sub = [name, miss].filter(Boolean).join(' · ') + old;
    return `<div class="srow${old ? ' old' : ''}"><div><b>${esc(sym)}</b><small>${esc(sub)}</small></div><span class="px">${esc(px)}</span><span class="ch ${cls}">${esc(ch)}</span>${removable ? `<button class="x" data-rm="${esc(sym)}" aria-label="Remove ${esc(sym)}">×</button>` : '<span></span>'}</div>`;
  }
  // small pop-up over the building: indexes + a few names, green up / red down
  const fmt = v => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const chip = c => `<span class="mch ${c >= 0 ? 'up' : 'dn'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c).toFixed(2)}%</span>`;
  NY.miniStocksHTML = function () {
    const st = status();
    let h = `<div class="mhd"><b>NYSE</b><span><i class="${st.open ? 'op' : ''}"></i>${esc(st.txt)}</span><button class="mx" data-mini="close" aria-label="Close">×</button></div>`;
    if (!snap) return h + '<p class="msub">Loading prices…</p>';
    h += '<div class="mix">' + (snap.indexes || []).map(i => `<div class="${i.changePct >= 0 ? 'up' : 'dn'}"><small>${esc(i.name)}</small><b>${fmt(i.value)}</b>${chip(i.changePct)}</div>`).join('') + '</div>';
    const pick = [...new Set([...mine, 'AAPL', 'NVDA', 'MSFT', 'META', 'VOO', 'QQQ'])].filter(s => quotes.has(s)).slice(0, 6);
    h += pick.map(s => { const q = quotes.get(s); return `<div class="mrow ${q.changePct >= 0 ? 'up' : 'dn'}"><b>${esc(s)}</b><span>$${fmt(q.price)}</span>${chip(q.changePct)}</div>`; }).join('');
    h += `<div class="mft"><span>${snap.live ? (status().open ? 'Live · updates every minute' : esc(fmtDay(snap.session)) + ' close') : esc(fmtDay(snap.session)) + ' close'}</span><button class="chip on" data-mini="all">See all</button></div>`;
    return h;
  };
  NY.renderStocks = function () {
    const st = status();
    $('#mkStatus').innerHTML = `<i class="${st.open ? 'op' : ''}"></i><span>NYSE · ${esc(st.txt)}</span>`;
    document.querySelectorAll('#stTabs .tab').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const list = tab === 'mine' ? mine.map(s => [s, '']) : LISTS[tab];
    $('#stList').innerHTML = list.length ? list.map(([s, n]) => row(s, n, tab === 'mine')).join('') : '<p>Your list is empty. Add a ticker below.</p>';
    $('#stAdd').style.display = tab === 'mine' ? '' : 'none';
    const ix = snap && snap.indexes ? '<div class="ixs">' + snap.indexes.map(i => `<div><small>${esc(i.name)}</small><b>${i.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b><span class="ch ${i.changePct >= 0 ? 'up' : 'dn'}">${i.changePct >= 0 ? '+' : ''}${i.changePct.toFixed(2)}%</span></div>`).join('') + '</div>' : '';
    $('#stIdx').innerHTML = ix;
    if (snap) {
      const up = new Date(snap.updated).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      $('#stSource').innerHTML = snap.live
        ? `${st.open ? 'Live prices, refreshed every minute' : 'Prices from the ' + esc(fmtDay(snap.session)) + ' close'}. Updated ${esc(up)} ET from ${esc(snap.source)}; may be delayed. Not investment advice.`
        : `Prices as of the ${esc(fmtDay(snap.session))} close. Updated ${esc(up)} ET from ${esc(snap.source)}. Rows marked with an older date haven't refreshed yet. Not investment advice.`;
    } else $('#stSource').textContent = 'Loading prices…';
    if (provider) refresh(list.map(l => l[0]));
  };
  $('#stTabs').onclick = e => { const b = e.target.closest('.tab'); if (!b) return; tab = b.dataset.t; NY.renderStocks(); };
  $('#stList').onclick = e => { const b = e.target.closest('[data-rm]'); if (!b) return; mine = mine.filter(s => s !== b.dataset.rm); save(); NY.renderStocks(); };
  $('#stAdd').onsubmit = e => {
    e.preventDefault(); const v = $('#stInput').value.trim().toUpperCase();
    if (!/^[A-Z][A-Z.\-]{0,9}$/.test(v)) { $('#stInput').value = ''; return; }
    if (!mine.includes(v)) mine.push(v); save(); $('#stInput').value = ''; NY.renderStocks(); loadSnap();
  };
  // the building itself: click the NYSE on the map
  NY.initStocks = function () {
    const [x, y] = NY.ll(40.70690, -74.01127);
    NY.pickables.push({ kind: 'nyse', o: {}, pos: () => [x, y, 30], info: () => ({ bullet: '$', color: '#0b6e3b', title: 'New York Stock Exchange', lines: ['11 Wall Street', 'NYSE · ' + status().txt] }) });
    NY.nysePos = [x, y];
    initProvider(); loadSnap();
    let lastLoad = Date.now();
    setInterval(() => { const every = status().open ? 60000 : 10 * 60000; if (Date.now() - lastLoad >= every - 500) { lastLoad = Date.now(); loadSnap(); } }, 15000);
    setInterval(() => { if ($('#p-stocks').classList.contains('open')) NY.renderStocks(); }, 60000);
  };
})(window.NY);
