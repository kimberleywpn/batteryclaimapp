import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createCreditNoteRow, createCreditNoteHeader, creditAmountCents, creditNoteColumns,
  creditNoteHeaderFields, creditNoteClipboard, creditNoteDocumentClipboard, isCreditNoteClaim } from './creditNoteClipboard.js';

const claim = { id: 'claim-1', serial: '000123', debtorCode: 'D1', customer: 'Dealer', branchName: 'Branch',
  salesperson: 'Agent', itemGroup: 'BC', itemDescription: 'Battery description', itemCode: 'STOCKCODE',
  crfNo: 'CRF1', batteryUsedMonths: 5, warehouse: { postResult: 'SB', batchCode: '6E' },
  admin: { result: 'Claim In Value' } };
const read = text => {
  const book = XLSX.read(text, { type: 'string', raw: true, FS: '\t' });
  return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' });
};

test('Credit Note matches the source document signature, master positions and 27 detail columns', () => {
  const row = { ...createCreditNoteRow(claim), UnitPrice: '413' };
  const values = read(creditNoteDocumentClipboard(createCreditNoteHeader([claim], '2026-12-29'), [row]));
  assert.equal(values[0][0], 'AutoCount Accounting Credit Note');
  assert.deepEqual(values.slice(2,40).map(row => row[0]), creditNoteHeaderFields);
  assert.deepEqual(values[11].slice(0,2), ['Date','46385']);
  assert.deepEqual(values[19].slice(0,2), ['Description','CLAIM BATTERY']);
  assert.deepEqual(values[20].slice(0,2), ['Ref','BC']);
  assert.deepEqual(values[21].slice(0,2), ['RefDocNo','CRF1']);
  assert.equal(values[37][0], 'UDF_Commisionable');
  assert.equal(values[38][0], 'UDF_OrderId');
  assert.equal(values[39][0], 'UDF_MpOrderId');
  assert.deepEqual(values[40], creditNoteColumns);
  assert.equal(values[41].length, 27);
  assert.equal(values[41][0], ''); // Financial credit, not replacement stock.
  assert.equal(values[41][10], '1');
  assert.equal(values[41][12], '413.00');
  assert.equal(values[41][15], '413.00');
  assert.equal(values[41][19], '625/0000');
  assert.equal(values[41][8], 'BC');
  assert.ok(!values[40].includes('UDF_ReplaceSN'));
});

test('manual amounts begin blank and reject blank, zero, negative, nonnumeric or overprecision values', () => {
  const row = createCreditNoteRow(claim);
  assert.equal(row.UnitPrice, '');
  for (const value of ['', '0', '-10', '1.234', 'NaN', 'Infinity', '1e3']) {
    assert.equal(creditAmountCents(value), null);
    assert.throws(() => creditNoteClipboard([{ ...row, UnitPrice: value }]), /credit amount/);
  }
  assert.equal(creditAmountCents('0.01'), 1);
  assert.equal(creditAmountCents('413.1'), 41310);
  assert.throws(() => creditNoteClipboard([{ ...row, UnitPrice: '10', AccNo: '' }]), /account/);
});

test('multi-line credits preserve editable amounts, serial text, rich text and long descriptions', () => {
  const row = createCreditNoteRow(claim);
  const second = createCreditNoteRow({ ...claim, id: 'claim-2', serial: '000124' });
  const values = read(creditNoteClipboard([{ ...row, UnitPrice: '0.10', Description: 'Line\nwith\t"quotes"',
    furtherDescription: 'Serial 000123\nwith {braces} 中文' }, { ...second, UnitPrice: '0.20' }]));
  assert.equal(values.length, 3);
  assert.equal(values[1][3], 'Line\nwith\t"quotes"');
  assert.equal(values[1][12], '0.10');
  assert.equal(values[2][15], '0.20');
  assert.match(values[1][26], /Serial 000123/);
  assert.match(values[1][26], /\\line/);
  assert.match(values[2][26], /Serial No : 000124/);
  assert.equal(creditAmountCents('0.10') + creditAmountCents('0.20'), 30);
});

test('claim-in-value variants select Credit Note and further description follows the supplied sample', () => {
  assert.equal(isCreditNoteClaim(claim), true);
  assert.equal(isCreditNoteClaim({ admin: { result: 'Claim In Value (Loyalty Compensation)' } }), true);
  assert.equal(isCreditNoteClaim({ admin: { result: 'Compensation Of Claims' } }), false);
  assert.equal(createCreditNoteRow(claim).furtherDescription, 'Serial No : 000123\nItem Ref No : SB 5 6E');
  assert.throws(() => creditNoteDocumentClipboard({ Date: '2026-02-30' }, []), /valid document date/);
});

test('Credit Note does not include an unsupported Reason field or put the app result into Remark 1', () => {
  const header = createCreditNoteHeader([claim], '2026-12-31');
  assert.equal(Object.hasOwn(header, 'Reason'), false);
  assert.equal(header.Remark1, '');
  const text = creditNoteDocumentClipboard(header, [{ ...createCreditNoteRow(claim), UnitPrice: '10' }]);
  assert.ok(!text.includes('Reason\t'));
  assert.ok(!text.includes('Remark1\tClaim In Value'));
});
