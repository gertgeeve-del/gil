export const COINS = { BTC: 'Bitcoin', ETH: 'Ethereum', XRP: 'XRP' };
export const DEFAULTS = { fee: 0.0025, target: 0.02, margin: 0.01, dip: 0.05, days: 20 };

export function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  row.push(field); rows.push(row);
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

export const FIELDS = {
  date: ['datum', 'date', 'created', 'tijd', 'time'],
  type: ['type', 'soort', 'side', 'transactie'],
  coin: ['munt', 'coin', 'asset', 'currency', 'valuta', 'crypto', 'market', 'markt', 'pair'],
  qty: ['aantal', 'quantity', 'hoeveelheid', 'amount', 'volume'],
  eur: ['totaal', 'total', 'bedrag', 'waarde', 'value', 'eur', 'amount'],
  status: ['status'],
};

export function guessMapping(header) {
  const names = header.map((h) => h.trim().toLowerCase());
  const used = new Set(), map = {};
  for (const [field, words] of Object.entries(FIELDS)) {
    map[field] = -1;
    for (const exact of [true, false]) {
      for (const w of words) {
        const i = names.findIndex((n, j) => !used.has(j) && (exact ? n === w : n.includes(w)));
        if (i >= 0) { map[field] = i; used.add(i); break; }
      }
      if (map[field] >= 0) break;
    }
  }
  return map;
}

// Geeft ',' of '.' terug, of '' als het bestand beide lezingen toelaat.
export function decimalMark(rows, map) {
  const votes = new Set();
  let ambiguous = false;
  for (const r of rows.slice(1)) {
    for (const i of [map.qty, map.eur]) {
      const s = String(r[i] ?? '').replace(/[^\d.,]/g, '');
      const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
      if (last < 0) continue;
      const mark = s[last], other = mark === ',' ? '.' : ',';
      if (s.includes(other)) votes.add(mark);
      else if (s.indexOf(mark) !== last) votes.add(other);
      else if (s.length - last - 1 !== 3 || /^0[.,]/.test(s)) votes.add(mark);
      else ambiguous = true;
    }
  }
  if (votes.size === 1) return [...votes][0];
  return votes.size === 0 && !ambiguous ? ',' : '';
}

export function toNumber(value, mark) {
  let s = String(value ?? '').replace(/[€\s]|EUR/gi, '');
  s = s.split(mark === ',' ? '.' : ',').join('').replace(mark, '.');
  return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export function toTime(value) {
  const s = String(value ?? '').trim();
  let y, m, d, rest, hit;
  if ((hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/))) [, y, m, d, rest] = hit;
  else if ((hit = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(.*)$/))) [, d, m, y, rest] = hit;
  else return NaN;
  const t = rest.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const time = Date.UTC(+y, m - 1, +d, t ? +t[1] : 0, t ? +t[2] : 0, t && t[3] ? +t[3] : 0);
  const check = new Date(time);
  return check.getUTCDate() === +d && check.getUTCMonth() === m - 1 ? time : NaN;
}

function toCoin(value) {
  const s = String(value ?? '').trim().toUpperCase();
  for (const [code, name] of Object.entries(COINS)) {
    if (s === name.toUpperCase() || s.split(/[^A-Z]+/).includes(code)) return code;
  }
  return '';
}

function toKind(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (/^(verkoop|verkocht|sell|sold)/.test(s) || /\bsell\b/.test(s)) return 'sell';
  if (/^(koop|aankoop|gekocht|buy|bought)/.test(s) || /\bbuy\b/.test(s)) return 'buy';
  return 'other';
}

export function toTransactions(rows, map, mark) {
  const txs = [], ignored = [];
  rows.slice(1).forEach((r, n) => {
    if (/cancel|geannuleerd|open|pending|failed|mislukt|expired|verlopen/i.test(r[map.status] ?? '')) return;
    const coin = toCoin(r[map.coin]);
    if (!coin) { ignored.push(n + 2); return; }
    const tx = {
      coin, kind: toKind(r[map.type]), time: toTime(r[map.date]),
      qty: Math.abs(toNumber(r[map.qty], mark)), eur: Math.abs(toNumber(r[map.eur], mark)),
    };
    if (tx.kind !== 'other' && !(tx.qty > 0 && tx.eur > 0 && Number.isFinite(tx.time))) tx.kind = 'unreadable';
    if (tx.kind === 'other' || tx.kind === 'unreadable') tx.raw = r.join(' | ');
    txs.push(tx);
  });
  return { txs, ignored };
}

const key = (t) => [t.time, t.kind, t.coin, t.qty, t.eur, t.raw ?? ''].join('|');

export function merge(old, fresh) {
  const have = new Map();
  for (const t of old) have.set(key(t), (have.get(key(t)) ?? 0) + 1);
  const out = [...old];
  for (const t of fresh) {
    const k = key(t);
    if (have.get(k) > 0) have.set(k, have.get(k) - 1);
    else out.push(t);
  }
  return out;
}

export function positions(txs, cfg) {
  const out = {};
  const ordered = [...txs].sort((a, b) => (a.time || 0) - (b.time || 0) || (a.kind === 'buy' ? -1 : 1));
  for (const t of ordered) {
    const p = (out[t.coin] ??= { qty: 0, cost: 0, realised: 0, problem: '' });
    if (t.kind === 'buy') {
      p.qty += t.qty;
      p.cost += t.eur * (1 + cfg.fee);
    } else if (t.kind === 'sell') {
      if (t.qty > p.qty * (1 + 1e-6) + 1e-8) p.problem = 'Meer verkocht dan gekocht: er ontbreken aankopen.';
      const sold = Math.min(t.qty, p.qty);
      const part = p.qty ? (p.cost * sold) / p.qty : 0;
      p.realised += t.eur * (1 - cfg.fee) - part;
      p.qty -= sold;
      p.cost -= part;
      if (p.qty < 1e-8) { p.qty = 0; p.cost = 0; }
    } else {
      p.problem = 'Regel met overboeking, ruil of onleesbare gegevens: kostprijs onzeker.';
    }
  }
  return out;
}

export function advise(pos, price, closes, cfg) {
  if (pos?.problem) return { action: 'CHECK', why: pos.problem };
  if (pos && pos.qty > 0) {
    const goal = pos.cost * (1 + cfg.target);
    const minPrice = goal / (pos.qty * (1 - cfg.fee));
    const breakEven = pos.cost / (pos.qty * (1 - cfg.fee));
    const net = pos.qty * price * (1 - cfg.fee);
    return { action: price * (1 - cfg.margin) >= minPrice ? 'SELL' : 'HOLD', minPrice, breakEven, result: net - pos.cost };
  }
  const recent = closes.slice(-cfg.days);
  if (recent.length < cfg.days) return { action: 'WAIT', why: 'Te weinig koershistorie.' };
  const average = recent.reduce((a, b) => a + b, 0) / recent.length;
  return { action: price <= average * (1 - cfg.dip) ? 'BUY' : 'WAIT', average, gap: price / average - 1 };
}
