import { COINS, DEFAULTS, parseCsv, guessMapping, decimalMark, toTransactions, merge, positions, advise } from './logic.js';

const API = 'https://api.bitvavo.com/v2';
const STORE = 'crypto-advies-transacties';
const $ = (id) => document.getElementById(id);
const eur = (n) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: Math.abs(n) < 10 ? 4 : 2 }).format(n);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let market = {};

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) ?? []; } catch { return []; }
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

async function refresh() {
  $('stamp').textContent = 'Koersen ophalen…';
  const next = {};
  await Promise.all(Object.keys(COINS).map(async (coin) => {
    try {
      const [ticker, candles] = await Promise.all([
        getJson(`${API}/ticker/price?market=${coin}-EUR`),
        getJson(`${API}/${coin}-EUR/candles?interval=1d&limit=30`),
      ]);
      const price = Number([ticker].flat()[0].price);
      if (!(price > 0)) throw new Error('geen prijs');
      // Nieuwste eerst; de lopende dag telt niet mee in het gemiddelde.
      const today = new Date().setUTCHours(0, 0, 0, 0);
      next[coin] = { price, closes: candles.filter((c) => c[0] < today).map((c) => Number(c[4])).reverse() };
    } catch { /* kaart toont dat de koers ontbreekt */ }
  }));
  market = next;
  $('stamp').textContent = Object.keys(next).length
    ? `Bijgewerkt ${new Date().toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })}`
    : 'Geen koersen: controleer je internetverbinding en tik op Vernieuwen.';
  render();
}

const LABEL = { SELL: 'Verkopen', HOLD: 'Vasthouden', BUY: 'Kopen overwegen', WAIT: 'Wachten', CHECK: 'Geen advies' };

function row(dl, name, value, cls = '') {
  dl.append(el('dt', { textContent: name }), el('dd', { textContent: value, className: cls }));
}

function render() {
  const pos = positions(load(), DEFAULTS);
  const cards = Object.entries(COINS).map(([coin, name]) => {
    const p = pos[coin], m = market[coin];
    const a = !m ? { action: 'CHECK', why: 'Geen actuele koers.' } : advise(p, m.price, m.closes, DEFAULTS);
    const dl = el('dl');
    if (m) row(dl, 'Koers nu (Bitvavo)', eur(m.price));
    if (p?.qty && !p.problem) {
      row(dl, 'In bezit', `${p.qty.toLocaleString('nl-NL', { maximumFractionDigits: 8 })} ${coin}`);
      row(dl, 'Inleg incl. kosten', eur(p.cost));
    }
    if (a.minPrice) {
      row(dl, 'Quitte bij', eur(a.breakEven));
      row(dl, 'Verkoop niet onder', eur(a.minPrice));
      row(dl, 'Resultaat bij verkoop nu', eur(a.result), a.result >= 0 ? 'plus' : 'min');
    }
    if (a.average) row(dl, 'T.o.v. 20-daags gemiddelde', `${(a.gap * 100).toFixed(1).replace('.', ',')}%`);
    const card = el('article', { className: `card ${a.action}` },
      el('h2', { textContent: name }), el('div', { className: 'advice', textContent: LABEL[a.action] }));
    if (a.why) card.append(el('p', { textContent: a.why }));
    if (a.action === 'SELL') card.append(el('p', { textContent: `Verkoop alles, alleen als Coinmerce minstens ${eur(a.minPrice)} biedt.` }));
    card.append(dl);
    return card;
  });
  $('cards').replaceChildren(...cards);

  const total = Object.values(pos).reduce((s, p) => s + (p.problem ? 0 : p.realised), 0);
  const count = load().length;
  $('summary').replaceChildren(el('div', { className: 'box', textContent: count
    ? `${count} transacties geïmporteerd. Gerealiseerd resultaat: ${eur(total)}`
    : 'Nog geen transacties geïmporteerd. Importeer eerst je CSV; anders weet de app niet wat je al bezit.' }));
}

const NAMES = { date: 'Datum', type: 'Koop of verkoop', coin: 'Munt', qty: 'Aantal munten', eur: 'Bedrag in euro', status: 'Status (mag leeg)' };

function preview(rows) {
  const header = rows[0];
  const map = guessMapping(header);
  const box = $('preview');
  const picks = Object.entries(NAMES).map(([field, label]) => {
    const select = el('select', {}, el('option', { value: '-1', textContent: '—' }),
      ...header.map((h, i) => el('option', { value: String(i), textContent: h || `Kolom ${i + 1}` })));
    select.value = String(map[field]);
    select.onchange = () => { map[field] = Number(select.value); check(); };
    return el('label', { className: 'pick' }, label, select);
  });
  const mark = el('select', {}, el('option', { value: '', textContent: 'kies…' }),
    el('option', { value: ',', textContent: '1.234,56' }), el('option', { value: '.', textContent: '1,234.56' }));
  mark.value = decimalMark(rows, map);
  mark.onchange = () => check();
  const report = el('div');
  const ok = el('button', { textContent: 'Importeren' });
  let result = null;

  function check() {
    result = null;
    ok.disabled = true;
    if (['date', 'type', 'coin', 'qty', 'eur'].some((f) => map[f] < 0) || !mark.value) {
      report.replaceChildren(el('p', { textContent: 'Kies hierboven de juiste kolommen en getalnotatie.' }));
      return;
    }
    result = toTransactions(rows, map, mark.value);
    ok.disabled = !result.txs.length;
    const word = { buy: 'koop', sell: 'verkoop', other: 'anders', unreadable: 'onleesbaar' };
    const table = el('table', {}, el('tr', {}, ...['Datum', 'Soort', 'Munt', 'Aantal', 'Bedrag'].map((t) => el('th', { textContent: t }))),
      ...result.txs.slice(0, 8).map((t) => el('tr', {}, ...[
        Number.isFinite(t.time) ? new Date(t.time).toLocaleDateString('nl-NL', { timeZone: 'UTC' }) : '?',
        word[t.kind], t.coin, Number.isFinite(t.qty) ? t.qty.toLocaleString('nl-NL', { maximumFractionDigits: 8 }) : '?',
        Number.isFinite(t.eur) ? eur(t.eur) : '?',
      ].map((v) => el('td', { textContent: v })))));
    const bad = result.txs.filter((t) => t.kind === 'other' || t.kind === 'unreadable').length;
    report.replaceChildren(
      el('p', { textContent: `${result.txs.length} regels voor BTC, ETH en XRP, ${bad} niet te verwerken, ${result.ignored.length} overige regels overgeslagen. Controleer de eerste regels:` }),
      el('div', { className: 'scroll' }, table));
  }

  ok.onclick = () => {
    const before = load();
    const all = merge(before, result.txs);
    try { localStorage.setItem(STORE, JSON.stringify(all)); }
    catch { $('status').textContent = 'Opslaan is mislukt. Staat Safari in privémodus?'; return; }
    box.replaceChildren();
    $('status').textContent = `${all.length - before.length} nieuwe transacties opgeslagen.`;
    render();
  };
  box.replaceChildren(...picks, el('label', { className: 'pick' }, 'Getalnotatie', mark), report, ok);
  check();
}

$('file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  $('status').textContent = '';
  const rows = parseCsv(await file.text());
  if (rows.length < 2) { $('status').textContent = 'Dit bestand bevat geen transactieregels.'; return; }
  preview(rows);
};
$('wipe').onclick = () => {
  if (!confirm('Alle geïmporteerde transacties op dit apparaat wissen?')) return;
  localStorage.removeItem(STORE);
  $('status').textContent = 'Gewist.';
  render();
};
$('refresh').onclick = refresh;
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
refresh();
