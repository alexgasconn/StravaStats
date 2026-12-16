import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchWeightSheet, parseWeightSheet } from './weight-sheet.mjs';

test('reads Catalan columns, decimal commas and dates chronologically', () => {
  const csv = '\uFEFFID,Dia,Pes,Tendency\r\n1,12/02/2026,"70,5",70\r\n2,01/01/2026,"69,8",69\r\n3,02/01/2026,,69\r\n';
  assert.deepEqual(parseWeightSheet(csv), [
    { date: '2026-01-01', weight: 69.8 },
    { date: '2026-02-12', weight: 70.5 }
  ]);
});

test('rejects invalid measurements and missing columns', () => {
  assert.throws(() => parseWeightSheet('Dia,Other\n01/01/2026,1'), /missing date or weight/);
  assert.throws(() => parseWeightSheet('Dia,Pes\n31/02/2026,70'), /invalid date or weight/);
  assert.throws(() => parseWeightSheet('Dia,Pes\n01/01/2026,"70,3'), /invalid CSV/);
});

test('surfaces sheet request failures', async () => {
  await assert.rejects(fetchWeightSheet(async () => ({ ok: false, status: 503 })), /HTTP 503/);
});
