// Live market prices for Pocket NYC. Fetches Yahoo Finance chart data server-side
// (unofficial, free, may be delayed) and caches it at the edge for 60 seconds.
const IDX = [['^GSPC', 'S&P 500'], ['^DJI', 'Dow'], ['^IXIC', 'Nasdaq'], ['^RUT', 'Russell 2000']];
const DEFAULT = 'SPY,DIA,QQQ,IWM,GLD,TLT,IBIT,AAPL,MSFT,NVDA,GOOGL,AMZN,META,TSLA,BRK.B,JPM,V,WMT,LLY,COST,NFLX,VOO,VTI,SCHD,VXUS,VUG,BND,JEPI';
const UA = 'Mozilla/5.0 (compatible; PocketNYC/1.0; +https://pocketnyc.life)';
async function one(sym) {
  const y = sym.replace('.', '-');
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?interval=1d&range=1d`, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json(); const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
  if (!m || typeof m.regularMarketPrice !== 'number') throw new Error('no data');
  const prev = m.chartPreviousClose ?? m.previousClose;
  const t = new Date((m.regularMarketTime || 0) * 1000);
  const asOf = t.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return { price: m.regularMarketPrice, changePct: prev ? (m.regularMarketPrice / prev - 1) * 100 : 0, asOf, time: t.toISOString() };
}
module.exports = async (req, res) => {
  const want = String((req.query && req.query.s) || DEFAULT).toUpperCase().split(',').map(s => s.trim()).filter(s => /^[A-Z.\-]{1,10}$/.test(s)).slice(0, 60);
  const syms = [...new Set(want)];
  const [qs, ix] = await Promise.all([
    Promise.allSettled(syms.map(one)),
    Promise.allSettled(IDX.map(([s]) => one(s)))
  ]);
  const quotes = {}; let newest = '';
  qs.forEach((r, i) => { if (r.status === 'fulfilled') { quotes[syms[i]] = r.value; if (r.value.time > newest) newest = r.value.time; } });
  const indexes = [];
  ix.forEach((r, i) => { if (r.status === 'fulfilled') indexes.push({ name: IDX[i][1], value: r.value.price, changePct: r.value.changePct }); });
  const ok = Object.keys(quotes).length > 0;
  res.setHeader('Cache-Control', ok ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store');
  res.status(ok ? 200 : 502).json({
    live: true, updated: new Date().toISOString(), source: 'Yahoo Finance',
    session: newest ? new Date(newest).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null,
    symbols: syms, indexes, quotes
  });
};
