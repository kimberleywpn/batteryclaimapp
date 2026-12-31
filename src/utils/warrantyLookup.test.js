import test from 'node:test';
import assert from 'node:assert/strict';
import { createWarrantyLookup } from '../../server/warrantyLookup.mjs';

const config = { GRAVITY_FORMS_URL: 'https://kaishen.com.my', GRAVITY_FORMS_CONSUMER_KEY: 'test-key',
  GRAVITY_FORMS_CONSUMER_SECRET: 'test-secret', GRAVITY_FORMS_WARRANTY_FORM_IDS: '13,14' };
const json = data => ({ ok: true, json: async () => data });

test('searches both forms by exact serial, maps their different fields and excludes personal contacts', async () => {
  const calls = [];
  const lookup = createWarrantyLookup(config, async (url, options) => {
    calls.push({ url, options });
    const id = url.pathname.includes('/13/') ? '13' : '14';
    return json({ total_count: 1, entries: [{ id: id + '001', form_id: id, '51': 'Q001619',
      '48': 'Bermaz Model', '60': id === '13' ? 'Bermaz Dealer' : 'MF Model', '39': 'MF Dealer',
      '56': '2026-01-01', date_created: '2026-01-02 00:00:00', '55': 'https://kaishen.com.my/invoice.pdf',
      '41': 'Private Name', '42': 'Private Phone', '43': 'private@example.com' }] });
  });
  const result = await lookup(' q001619 ');
  assert.equal(result.status, 'found'); assert.equal(result.records.length, 2);
  assert.equal(result.records[0].dealer, 'Bermaz Dealer');
  assert.equal(result.records[1].batteryModel, 'MF Model');
  assert.equal(result.records[1].dealer, 'MF Dealer');
  assert.ok(!JSON.stringify(result).includes('Private'));
  assert.ok(!JSON.stringify(result).includes('private@example.com'));
  assert.deepEqual(JSON.parse(calls[0].url.searchParams.get('search')).field_filters,
    [{ key: '51', value: 'Q001619', operator: '=' }]);
  assert.equal(calls[0].options.redirect, 'error');
});

test('does not report not-found when either form is unavailable', async () => {
  const lookup = createWarrantyLookup(config, async url => url.pathname.includes('/13/')
    ? { ok: false, status: 403 } : json({ entries: [], total_count: 0 }));
  const result = await lookup('Q001619');
  assert.equal(result.status, 'unavailable');
  assert.equal(result.unavailableForms[0].formId, '13');
  assert.ok(!JSON.stringify(result).includes('test-secret'));
});

test('filters neighboring serials and unsafe proof links, reports genuine no-match', async () => {
  const lookup = createWarrantyLookup(config, async url => json({ total_count: 2, entries: [
    { id: '1', form_id: url.pathname.includes('/13/') ? 13 : 14, '51': 'Q001619',
      '55': '["javascript:alert(1)","https://other.example/invoice","https://kaishen.com.my/invoice.pdf"]' },
    { id: '2', form_id: 13, '51': 'Q0016190' }] }));
  const result = await lookup('Q001619');
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records[0].proofOfPurchase, ['https://kaishen.com.my/invoice.pdf']);
  const empty = await createWarrantyLookup(config, async () => json({ entries: [], total_count: 0 }))('Q000000');
  assert.equal(empty.status, 'not_found');
});

test('rejects missing config and invalid serials without calling WordPress', async () => {
  const request = () => assert.fail('No requests expected');
  await assert.rejects(createWarrantyLookup({}, request)('Q001619'), /not configured/);
  await assert.rejects(createWarrantyLookup(config, request)('<invalid>'), /valid battery serial/);
});

test('partial search requires four characters before contacting WordPress', async () => {
  await assert.rejects(createWarrantyLookup(config, () => assert.fail('No request expected'))('619', { partial: true }), /at least 4/);
});

test('partial results put older exact matches first, deduplicate and cap output at twenty', async () => {
  const calls = [];
  const lookup = createWarrantyLookup(config, async url => {
    const search = JSON.parse(url.searchParams.get('search')).field_filters[0];
    calls.push(search.operator);
    const id = url.pathname.includes('/13/') ? '13' : '14';
    if (id === '14') return json({ total_count: 0, entries: [] });
    if (search.operator === '=') return json({ total_count: 1, entries: [
      { id: 'old-exact', form_id: '13', '51': '1619', date_created: '2020-01-01 00:00:00' }] });
    assert.equal(url.searchParams.get('paging[page_size]'), '21');
    return json({ total_count: 30, entries: Array.from({ length: 21 }, (_,i) => ({
      id: String(i), form_id: '13', '51': `Q1619${i}`, date_created: '2026-01-01 00:00:00' })) });
  });
  const result = await lookup('1619', { partial: true });
  assert.equal(result.partial, true);
  assert.equal(result.records.length, 20);
  assert.equal(result.records[0].entryId, 'old-exact');
  assert.equal(result.records[0].exactMatch, true);
  assert.equal(result.hasMore, true);
  assert.equal(calls.length, 4);
});

test('partial matches remain candidates and duplicate exact entries appear once', async () => {
  const lookup = createWarrantyLookup(config, async url => {
    const id = url.pathname.includes('/13/') ? '13' : '14';
    const exact = JSON.parse(url.searchParams.get('search')).field_filters[0].operator === '=';
    const entries = id === '14' ? [] : [{ id: '1', form_id: '13', '51': 'Q001619' },
      ...(!exact ? [{ id: '2', form_id: '13', '51': 'Q0016190' }, { id: '3', form_id: '13', '51': 'UNRELATED' }] : [])];
    return json({ total_count: entries.length, entries });
  });
  const result = await lookup('Q001619', { partial: true });
  assert.equal(result.records.length, 2);
  assert.equal(result.records[0].exactMatch, true);
  assert.equal(result.records[1].exactMatch, false);
  assert.equal(result.hasMore, false);
});
