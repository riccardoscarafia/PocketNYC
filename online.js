// Pocket NYC: live "people exploring right now" counter (Supabase Realtime Presence, no data stored)
(function () {
  const URL = 'https://axrilfuleeujagqrutyu.supabase.co';
  const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF4cmlsZnVsZWV1amFncXJ1dHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3NDcyMzEsImV4cCI6MjExMTMyMzIzMX0.VovD4aaXtMrwI-1MtUHI1eV1ywFiGHdX61j-mj8KyDg';
  if (!/pocketnyc\.(life|vercel\.app)$/.test(location.hostname) && !/^localhost|127\./.test(location.hostname)) return;
  const el = document.createElement('div'); el.id = 'online'; el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<i></i><b>1</b><span>exploring now</span>';
  const top = document.getElementById('top'); const clock = document.getElementById('clock');
  top.insertBefore(el, clock);
  const show = n => { el.querySelector('b').textContent = n.toLocaleString('en-US'); el.querySelector('span').textContent = n === 1 ? 'person exploring now' : 'people exploring now'; el.classList.add('on'); };
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
  s.onload = () => {
    try {
      const sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: false } });
      const me = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const ch = sb.channel('pocketnyc-online', { config: { presence: { key: me } } });
      const count = () => show(Math.max(1, Object.keys(ch.presenceState()).length));
      ch.on('presence', { event: 'sync' }, count).subscribe(async st => { if (st === 'SUBSCRIBED') { await ch.track({ at: Date.now() }); count(); } });
      document.addEventListener('visibilitychange', () => { if (document.hidden) ch.untrack(); else ch.track({ at: Date.now() }); });
    } catch (e) { }
  };
  document.head.appendChild(s);
})();
