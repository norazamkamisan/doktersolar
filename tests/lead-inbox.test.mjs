import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInbox, projectIdFor, leadNotes } from '../server/lead-inbox.mjs';

const rows = [
  ['ld_abc', '2026-12-07', 'Aminah', '0123456789', 'a@x.my', 'Seremban', 'RM 450.50', 'https://drive.google.com/file/d/1', 'Solar rumah', 'Bil tinggi, minta sebut harga', 'Nak pasang solar', 'New', '', ''],
  ['ld_def', '2026-12-07', 'Done', '011', '', '', '', '', '', '', '', 'Imported', 'mk-ld_def', 'x'],
  ['', '', 'No key'],
  ['ld_js', '', 'Bad link', '012', '', '', 'abc', 'javascript:alert(1)', '', '', '', '', '', ''],
];

test('only rows not yet imported, with parsed values', () => {
  const l = parseInbox(rows);
  assert.deepEqual(l.map((x) => x.key), ['ld_abc', 'ld_js']);
  assert.equal(l[0].row, 2);
  assert.equal(l[0].monthlyBill, 450.5);
  assert.equal(l[1].row, 5);
  assert.equal(l[1].billLink, '');
  assert.equal(l[1].monthlyBill, 0);
});

test('stable project ids', () => {
  assert.equal(projectIdFor('LD Abc/1'), 'mk-ld-abc-1');
  assert.equal(projectIdFor('ld_abc'), projectIdFor('ld_abc'));
});

test('notes mention the bill or that it is still coming', () => {
  const [a, b] = parseInbox(rows);
  assert.match(leadNotes(a), /TNB bill: https:\/\/drive/);
  assert.match(leadNotes(b), /not received yet/);
});
