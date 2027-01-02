const forms = {
  '13': { name: 'Bermaz', model: '48', dealer: '60', mileage: '62', vehicle: '63' },
  '14': { name: 'MF Power', model: '60', dealer: '39', mileage: '61' },
};
const serialKey = value => String(value || '').trim().toUpperCase();
const plateKey = value => serialKey(value).replace(/[\s-]/g, '');
export function validateWarrantySearch(value, { partial = false, searchBy = 'serial' } = {}) {
  if (!['serial', 'all'].includes(searchBy)) throw problem('Select a valid registration search.', 400);
  const query = serialKey(value);
  const valid = searchBy === 'all' ? /^[A-Z0-9 -]{3,60}$/.test(query) : /^[A-Z0-9-]{3,60}$/.test(query);
  if (!valid || plateKey(query).length < 3) throw problem('Enter a valid battery serial number or car plate.', 400);
  if (partial && plateKey(query).length < 4) throw problem('Enter at least 4 characters of the serial number or car plate.', 400);
  return query;
}
function problem(message, status = 502) { return Object.assign(new Error(message), { status }); }

export function createWarrantyLookup(config, request = fetch) {
  let base;
  try { base = new URL(config.GRAVITY_FORMS_URL); } catch { /* handled below */ }
  const ids = String(config.GRAVITY_FORMS_WARRANTY_FORM_IDS || '13,14').split(',').map(id => id.trim());
  const configured = base?.origin === 'https://kaishen.com.my' && config.GRAVITY_FORMS_CONSUMER_KEY
    && config.GRAVITY_FORMS_CONSUMER_SECRET && ids.length && ids.every(id => forms[id]);
  const authorization = `Basic ${Buffer.from(`${config.GRAVITY_FORMS_CONSUMER_KEY}:${config.GRAVITY_FORMS_CONSUMER_SECRET}`).toString('base64')}`;
  function fileLinks(value) {
    let values = [value];
    if (String(value || '').startsWith('[')) { try { values = JSON.parse(value); } catch { values = []; } }
    return (Array.isArray(values) ? values : []).filter(value => {
      try { return new URL(value).origin === base.origin; } catch { return false; }
    });
  }
  async function searchForm(id, query, partial = false, field = 'serial') {
    const mapping = forms[id], records = [];
    const serial = field === 'plate' ? plateKey(query) : serialKey(query).replace(/\s/g, '');
    const fieldId = field === 'plate' ? mapping.vehicle : '51';
    const parts = serial.match(/[A-Z]+|[0-9]+/g) || [];
    const filters = field !== 'plate' ? [{ key: fieldId, value: serial, operator: partial ? 'CONTAINS' : '=' }]
      : partial ? parts.map(value => ({ key: fieldId, value, operator: 'CONTAINS' }))
      : [...new Set([serialKey(query), serial, parts.join(' '), parts.join('-')])].map(value => ({ key: fieldId, value, operator: '=' }));
    const fieldFilters = field === 'plate' && !partial && filters.length > 1 ? { ...filters, mode: 'any' } : filters;
    const pageSize = partial ? 21 : 50;
    let hasMore = false;
    for (let offset = 0; offset < 200; offset += pageSize) {
      const url = new URL(`/wp-json/gf/v2/forms/${id}/entries`, base);
      url.searchParams.set('search', JSON.stringify({ status: 'active', field_filters: fieldFilters }));
      url.searchParams.set('paging[page_size]', String(pageSize));
      url.searchParams.set('paging[offset]', String(offset));
      url.searchParams.set('sorting[key]', 'date_created');
      url.searchParams.set('sorting[direction]', 'DESC');
      url.searchParams.set('_field_ids', ['id','form_id','date_created','51','56','55','52','53',mapping.model,mapping.dealer,mapping.mileage,mapping.vehicle].filter(Boolean).join(','));
      let response;
      try { response = await request(url, { headers: { Authorization: authorization, Accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(12000) }); }
      catch { throw problem('WordPress could not be reached. Try again.'); }
      if (!response.ok) throw problem([401,403].includes(response.status)
        ? 'WordPress denied API access. Check the read-only key and its user permissions.'
        : 'WordPress could not complete the search. Try again.');
      let data;
      try { data = await response.json(); } catch { throw problem('WordPress returned an invalid response.'); }
      if (!Array.isArray(data.entries)) throw problem('WordPress returned an invalid response.');
      for (const entry of data.entries) {
        const entryValue = field === 'plate' ? plateKey(entry[fieldId]) : serialKey(entry[fieldId]);
        if (String(entry.form_id) !== id || !(partial ? entryValue.includes(serial) : entryValue === serial)) continue;
        records.push({ entryId: String(entry.id), formId: id, formName: mapping.name, serial: entry['51'],
          registeredAt: entry.date_created || '', purchaseDate: entry['56'] || '',
          batteryModel: entry[mapping.model] || '', dealer: entry[mapping.dealer] || '',
          carModel: entry['52'] || '', productionYear: entry['53'] || '', mileage: entry[mapping.mileage] || '',
          vehicleNumber: mapping.vehicle ? entry[mapping.vehicle] || '' : '', proofOfPurchase: fileLinks(entry['55']), exactMatch: entryValue === serial, matchType: field });
      }
      hasMore = offset + data.entries.length < Number(data.total_count) || (!Number.isFinite(Number(data.total_count)) && data.entries.length >= pageSize);
      if (partial && (field === 'serial' || records.length >= 21 || !hasMore)) return { records, hasMore };
      if (!hasMore || data.entries.length < pageSize) return { records, hasMore: false };
    }
    if (partial) return { records, hasMore };
    throw problem('Too many matching registrations. Please review the entries in WordPress.');
  }
  return async (serialValue, { partial = false, searchBy = 'serial' } = {}) => {
    if (!configured) throw problem('Warranty lookup is not configured. Check the backend Gravity Forms settings.', 503);
    const serial = validateWarrantySearch(serialValue, { partial, searchBy });
    const sources = [...new Set(ids)].flatMap(id => [{ id, field: 'serial' }, ...(searchBy === 'all' && forms[id].vehicle ? [{ id, field: 'plate' }] : [])]);
    const outcomes = await Promise.allSettled(sources.map(async ({ id, field }) => {
      if (!partial) return searchForm(id, serial, false, field);
      // Fetch exact matches separately so they cannot be hidden behind newer partial matches.
      const [exact, candidates] = await Promise.all([searchForm(id, serial, false, field), searchForm(id, serial, true, field)]);
      const unique = new Map([...exact.records, ...candidates.records].map(record => [record.entryId, record]));
      return { records: [...unique.values()], hasMore: candidates.hasMore };
    }));
    const records = [], unavailableForms = [];
    let hasMore = false;
    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') { records.push(...outcome.value.records); hasMore ||= outcome.value.hasMore; }
      else unavailableForms.push({ formId: sources[index].id, searchField: sources[index].field, message: outcome.reason.message });
    });
    const unique = new Map();
    for (const record of records) {
      const key = `${record.formId}-${record.entryId}`, previous = unique.get(key);
      if (!previous || record.exactMatch && !previous.exactMatch) unique.set(key, record);
    }
    const matches = [...unique.values()];
    matches.sort((a,b) => Number(b.exactMatch) - Number(a.exactMatch) || b.registeredAt.localeCompare(a.registeredAt));
    hasMore ||= partial && matches.length > 20;
    return { serial, query: serial, records: partial ? matches.slice(0,20) : matches, partial, hasMore, unavailableForms,
      status: matches.length ? 'found' : unavailableForms.length ? 'unavailable' : hasMore ? 'incomplete' : 'not_found', checkedAt: new Date().toISOString() };
  };
}
