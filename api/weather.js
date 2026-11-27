// Live weather for Pocket NYC: National Weather Service hourly forecast for Central Park, cached 10 minutes.
const UA = 'PocketNYC (https://pocketnyc.life, partnerships@riccardoscarafia.com)';
const wxOf = d => { d = (d || '').toLowerCase();
  if (/snow|flurr|sleet|ice/.test(d)) return 'snow'; if (/rain|shower|drizzle|thunder/.test(d)) return 'rain'; if (/fog|haze|mist/.test(d)) return 'fog';
  if (/mostly cloudy|^cloudy|overcast/.test(d)) return 'cloudy'; if (/partly|mostly sunny|mostly clear/.test(d)) return 'partly'; return 'clear'; };
module.exports = async (req, res) => {
  try {
    const h = { headers: { 'User-Agent': UA, Accept: 'application/geo+json' } };
    const pt = await (await fetch('https://api.weather.gov/points/40.7829,-73.9654', h)).json();
    const url = pt.properties && pt.properties.forecastHourly; if (!url) throw new Error('no forecast url');
    const f = await (await fetch(url, h)).json();
    const periods = (f.properties.periods || []).map(p => { const mph = parseInt((String(p.windSpeed).match(/\d+/g) || ['0']).pop());
      return { name: '', desc: p.shortForecast, t: p.temperature, wx: wxOf(p.shortForecast), wind: mph >= 18, heavy: /heavy/i.test(p.shortForecast), start: p.startTime, end: p.endTime }; });
    if (!periods.length) throw new Error('empty');
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    res.status(200).json({ updated: f.properties.updateTime || f.properties.generatedAt, source: 'National Weather Service (live)', station: 'New York City, Central Park', periods });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: String(e.message || e) });
  }
};
