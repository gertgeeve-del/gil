import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, guessMapping, toNumber, decimalMark, toTime, toTransactions, merge, positions, advise, DEFAULTS } from '../app/logic.js';

const HEAD = 'Datum;Type;Munt;Aantal;Bedrag\n';
const read = (body) => { const rows = parseCsv(HEAD + body); return toTransactions(rows, guessMapping(rows[0]), decimalMark(rows, guessMapping(rows[0]))); };

test('CSV met puntkomma, quotes en BOM', () => {
  assert.deepEqual(parseCsv('\ufeffa;b\r\n"x;y";"z ""q"""\r\n'), [['a', 'b'], ['x;y', 'z "q"']]);
});

test('getallen in Nederlandse en Engelse notatie', () => {
  assert.equal(toNumber('€ 1.234,56', ','), 1234.56);
  assert.equal(toNumber('1,234.56', '.'), 1234.56);
  assert.equal(toNumber('-0,005', ','), -0.005);
  assert.ok(Number.isNaN(toNumber('', ',')));
  assert.ok(Number.isNaN(toNumber('abc', ',')));
});

test('datums: ongeldig geeft NaN', () => {
  assert.equal(toTime('05-03-2026 14:30'), Date.UTC(2026, 2, 5, 14, 30));
  assert.equal(toTime('2026-03-05T14:30:00Z'), Date.UTC(2026, 2, 5, 14, 30));
  assert.ok(Number.isNaN(toTime('31-02-2026')));
  assert.ok(Number.isNaN(toTime('gisteren')));
});

test('koop en verkoop worden herkend, geannuleerd overgeslagen', () => {
  const rows = parseCsv('Date,Type,Currency,Amount,Total,Status\n2026-01-01,Buy,BTC,0.01,500.00,Completed\n2026-01-02,Sell,Bitcoin,0.01,600.00,Completed\n2026-01-03,Buy,BTC,1,1.00,Cancelled\n');
  const map = guessMapping(rows[0]);
  const { txs } = toTransactions(rows, map, decimalMark(rows, map));
  assert.deepEqual(txs.map((t) => [t.kind, t.coin]), [['buy', 'BTC'], ['sell', 'BTC']]);
});

test('kosten komen bovenop de inleg', () => {
  const p = positions(read('01-01-2026;Koop;BTC;0,01;500,00').txs, DEFAULTS);
  assert.equal(p.BTC.qty, 0.01);
  assert.ok(Math.abs(p.BTC.cost - 501.25) < 1e-9);
});

test('verkoop verlaagt positie tegen gemiddelde kostprijs en telt winst', () => {
  const p = positions(read('01-01-2026;Koop;BTC;1;100\n02-01-2026;Koop;BTC;1;200\n03-01-2026;Verkoop;BTC;1;300').txs, DEFAULTS);
  assert.equal(p.BTC.qty, 1);
  assert.ok(Math.abs(p.BTC.cost - 150.375) < 1e-9);
  assert.ok(Math.abs(p.BTC.realised - (299.25 - 150.375)) < 1e-9);
});

test('onbekend type, onleesbare regel of te veel verkocht blokkeert de munt', () => {
  for (const body of ['01-01-2026;Ontvangst;BTC;1;0', '01-01-2026;Koop;BTC;x;100', '01-01-2026;Verkoop;BTC;1;100', 'gisteren;Koop;BTC;1;100']) {
    const p = positions(read(body).txs, DEFAULTS);
    assert.ok(p.BTC.problem, body);
  }
});

test('nooit verkoopadvies onder het doel', () => {
  const pos = { qty: 1, cost: 100, realised: 0, problem: '' };
  for (let price = 1; price < 200; price += 0.01) {
    const a = advise(pos, price, Array(20).fill(100), DEFAULTS);
    if (a.action === 'SELL') assert.ok(price * (1 - DEFAULTS.margin) * (1 - DEFAULTS.fee) >= 102 - 1e-9, String(price));
  }
  assert.equal(advise(pos, 103, [], DEFAULTS).action, 'HOLD');
  assert.equal(advise(pos, 110, [], DEFAULTS).action, 'SELL');
});

test('minimale Coinmerce-prijs levert precies 2% na kosten', () => {
  const a = advise({ qty: 2, cost: 100, realised: 0, problem: '' }, 40, [], DEFAULTS);
  assert.ok(Math.abs(a.minPrice * 2 * (1 - DEFAULTS.fee) - 102) < 1e-9);
});

test('koopadvies alleen ruim onder het gemiddelde en zonder positie', () => {
  const closes = Array(20).fill(100);
  assert.equal(advise(undefined, 94, closes, DEFAULTS).action, 'BUY');
  assert.equal(advise(undefined, 96, closes, DEFAULTS).action, 'WAIT');
  assert.equal(advise(undefined, 50, [100], DEFAULTS).action, 'WAIT');
  assert.equal(advise({ qty: 1, cost: 100, realised: 0, problem: '' }, 50, closes, DEFAULTS).action, 'HOLD');
});

test('geblokkeerde munt krijgt geen koop- of verkoopadvies', () => {
  assert.equal(advise({ qty: 1, cost: 1, realised: 0, problem: 'x' }, 999, [], DEFAULTS).action, 'CHECK');
});

test('opnieuw importeren telt niets dubbel, gelijke orders blijven', () => {
  const a = read('01-01-2026;Koop;BTC;1;100\n01-01-2026;Koop;BTC;1;100').txs;
  assert.equal(merge(a, a).length, 2);
  assert.equal(merge(a, read('02-01-2026;Koop;BTC;1;100').txs).length, 3);
});
