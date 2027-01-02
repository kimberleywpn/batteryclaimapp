import test from 'node:test';
import assert from 'node:assert/strict';
import { warrantyPrintHtml, warrantyRegistrationFields } from './warrantyPrint.js';

const registration = { serial: 'Q001619', purchaseDate: '2025-07-12', registeredAt: '2025-07-13 23:30:00',
  formName: 'Bermaz', formId: '13', entryId: '9721', batteryModel: 'S95', dealer: 'Dealer', mileage: 0 };

test('half-page print contains only the selected registration and keeps submission date and zero mileage', () => {
  const html = warrantyPrintHtml(registration);
  assert.match(html, /size: A4 portrait/);
  assert.match(html, /min-height: 128mm/);
  assert.match(html, /Q001619/);
  assert.match(html, /Submission Date<\/dt><dd>13-07-2025/);
  assert.match(html, /Mileage \(km\)<\/dt><dd>0/);
  assert.match(html, /Entry 9721/);
  assert.ok(!warrantyRegistrationFields(registration).some(([label]) => label === 'Car Plate'));
});

test('registration details and print include the registered car plate', () => {
  const record = { ...registration, vehicleNumber: 'ABC 1234' };
  assert.deepEqual(warrantyRegistrationFields(record).find(([label]) => label === 'Car Plate'), ['Car Plate', 'ABC 1234']);
  assert.match(warrantyPrintHtml(record), /Car Plate<\/dt><dd>ABC 1234/);
});

test('print safely escapes registration text without loading external scripts or attachments', () => {
  const html = warrantyPrintHtml({ ...registration, dealer: '<script>alert("x")</script> & Dealer',
    proofOfPurchase: ['https://example.com/attachment'] });
  assert.match(html, /&lt;script&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('https://example.com/attachment'));
});
