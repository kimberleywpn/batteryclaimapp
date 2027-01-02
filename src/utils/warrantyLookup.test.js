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


test('combined search finds a car plate with spaces and never searches nonexistent plate fields', async () => {
  const calls = [];
  const lookup = createWarrantyLookup(config, async url => {
    const search = JSON.parse(url.searchParams.get('search'));
    const filters = search.field_filters;
    calls.push({ id: url.pathname.includes('/13/') ? '13' : '14', filters });
    if (filters[0].key !== '63') return json({ total_count: 0, entries: [] });
    assert.ok(url.searchParams.get('_field_ids').split(',').includes('63'));
    return json({ total_count: 1, entries: [{ id: 'plate-1', form_id: '13', '51': 'Q020544', '63': 'ABC 1234', '41': 'Private Contact' }] });
  });
  const result = await lookup('abc-1234', { partial: true, searchBy: 'all' });
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].serial, 'Q020544');
  assert.equal(result.records[0].vehicleNumber, 'ABC 1234');
  assert.equal(result.records[0].exactMatch, true);
  assert.equal(result.records[0].matchType, 'plate');
  assert.equal(calls.length, 6);
  assert.ok(!calls.some(call => call.id === '14' && call.filters[0].key === '63'));
  const exact = calls.find(call => call.filters[0].key === '63' && call.filters[0].operator === '=');
  assert.equal(exact.filters.mode, 'any');
  assert.deepEqual(Object.values(exact.filters).filter(value => typeof value === 'object').map(value => value.value).sort(), ['ABC 1234', 'ABC-1234', 'ABC1234']);
  assert.ok(!JSON.stringify(result).includes('Private Contact'));
});

test('combined search still searches both serial fields and deduplicates a plate and serial match', async () => {
  const lookup = createWarrantyLookup(config, async url => {
    const id = url.pathname.includes('/13/') ? '13' : '14';
    return json({ total_count: 1, entries: [{ id: 'same-id', form_id: id, '51': 'ABC1234', ...(id === '13' ? { '63': 'ABC-1234' } : {}) }] });
  });
  const result = await lookup('ABC1234', { partial: true, searchBy: 'all' });
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(record => record.formId), ['13', '14']);
  assert.ok(result.records.every(record => record.exactMatch));
});

test('older exact plate matches stay first and combined results are capped at twenty', async () => {
  const lookup = createWarrantyLookup(config, async url => {
    const filters = JSON.parse(url.searchParams.get('search')).field_filters;
    if (filters[0].key !== '63') return json({ total_count: 0, entries: [] });
    if (filters[0].operator === '=') return json({ total_count: 1, entries: [{ id: 'old-plate', form_id: '13', '51': 'OLD0001', '63': 'ABC 1234', date_created: '2020-01-01' }] });
    return json({ total_count: 30, entries: Array.from({ length: 21 }, (_, index) => ({ id: `new-${index}`, form_id: '13', '51': `NEW${index}`, '63': `ABC1234${index}`, date_created: '2026-01-01' })) });
  });
  const result = await lookup('ABC1234', { partial: true, searchBy: 'all' });
  assert.equal(result.records[0].entryId, 'old-plate');
  assert.equal(result.records[0].matchType, 'plate');
  assert.equal(result.records.length, 20);
  assert.equal(result.hasMore, true);
});

test('plate partial search filters neighboring plates and advances pages without skipping entries', async () => {
  const offsets = [];
  const lookup = createWarrantyLookup(config, async url => {
    const filters = JSON.parse(url.searchParams.get('search')).field_filters;
    if (filters[0].key !== '63' || filters[0].operator === '=') return json({ total_count: 0, entries: [] });
    const offset = Number(url.searchParams.get('paging[offset]')); offsets.push(offset);
    return json({ total_count: 22, entries: offset === 0 ? Array.from({ length: 21 }, (_, index) => ({ id: `wrong-${index}`, form_id: '13', '51': 'OTHER', '63': '1234 ABC' }))
      : [{ id: 'right', form_id: '13', '51': 'Q001619', '63': 'ABC 1234 X' }] });
  });
  const result = await lookup('ABC1234', { partial: true, searchBy: 'all' });
  assert.deepEqual(offsets, [0, 21]);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].entryId, 'right');
  assert.equal(result.records[0].exactMatch, false);
});

test('combined search validates meaningful length and rejects unsafe input before requests', async () => {
  const lookup = createWarrantyLookup(config, () => assert.fail('No request expected'));
  for (const value of ['A 1-', '----', '12 3']) await assert.rejects(lookup(value, { partial: true, searchBy: 'all' }), /at least 4|valid battery/);
  await assert.rejects(lookup('<script>', { partial: true, searchBy: 'all' }), /valid battery/);
  await assert.rejects(lookup('ABC1234', { partial: true, searchBy: 'unknown' }), /valid registration/);
});

test('failure of plate search preserves available serial results and reports incomplete search', async () => {
  const lookup = createWarrantyLookup(config, async url => {
    const filters = JSON.parse(url.searchParams.get('search')).field_filters;
    if (filters[0].key === '63') return { ok: false, status: 403 };
    return json({ total_count: 1, entries: [{ id: 'found', form_id: url.pathname.includes('/13/') ? '13' : '14', '51': 'Q001619' }] });
  });
  const result = await lookup('Q001619', { partial: true, searchBy: 'all' });
  assert.equal(result.status, 'found');
  assert.equal(result.records.length, 2);
  assert.equal(result.unavailableForms.length, 1);
  assert.equal(result.unavailableForms[0].searchField, 'plate');
});
