const forms = {
  '13': { name: 'Bermaz', model: '48', dealer: '60', mileage: '62', vehicle: '63' },
  '14': { name: 'MF Power', model: '60', dealer: '39', mileage: '61' },
};
const serialKey = value => String(value || '').trim().toUpperCase();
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
  async function searchForm(id, serial, partial = false) {
    const mapping = forms[id], records = [];
    for (let offset = 0; offset < 200; offset += 50) {
      const url = new URL(`/wp-json/gf/v2/forms/${id}/entries`, base);
      url.searchParams.set('search', JSON.stringify({ status: 'active', field_filters: [{ key: '51', value: serial, operator: partial ? 'CONTAINS' : '=' }] }));
      url.searchParams.set('paging[page_size]', partial ? '21' : '50');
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
        const entrySerial = serialKey(entry['51']);
        if (String(entry.form_id) !== id || !(partial ? entrySerial.includes(serial) : entrySerial === serial)) continue;
        records.push({ entryId: String(entry.id), formId: id, formName: mapping.name, serial: entry['51'],
          registeredAt: entry.date_created || '', purchaseDate: entry['56'] || '',
          batteryModel: entry[mapping.model] || '', dealer: entry[mapping.dealer] || '',
          carModel: entry['52'] || '', productionYear: entry['53'] || '', mileage: entry[mapping.mileage] || '',
          vehicleNumber: mapping.vehicle ? entry[mapping.vehicle] || '' : '', proofOfPurchase: fileLinks(entry['55']), exactMatch: entrySerial === serial });
      }
      if (partial) return { records, hasMore: Number(data.total_count) > data.entries.length || data.entries.length >= 21 };
      if (offset + data.entries.length >= Number(data.total_count) || data.entries.length < 50) return { records, hasMore: false };
    }
    throw problem('Too many matching registrations. Please review the entries in WordPress.');
  }
  return async (serialValue, { partial = false } = {}) => {
    if (!configured) throw problem('Warranty lookup is not configured. Check the backend Gravity Forms settings.', 503);
    const serial = serialKey(serialValue);
    if (!/^[A-Z0-9-]{3,60}$/.test(serial)) throw problem('This case needs a valid battery serial number.', 400);
    if (partial && serial.length < 4) throw problem('Enter at least 4 characters for a partial serial search.', 400);
    const outcomes = await Promise.allSettled([...new Set(ids)].map(async id => {
      if (!partial) return searchForm(id, serial);
      // Fetch exact matches separately so they cannot be hidden behind newer partial matches.
      const [exact, candidates] = await Promise.all([searchForm(id, serial), searchForm(id, serial, true)]);
      const unique = new Map([...exact.records, ...candidates.records].map(record => [record.entryId, record]));
      return { records: [...unique.values()], hasMore: candidates.hasMore };
    }));
    const records = [], unavailableForms = [];
    let hasMore = false;
    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') { records.push(...outcome.value.records); hasMore ||= outcome.value.hasMore; }
      else unavailableForms.push({ formId: [...new Set(ids)][index], message: outcome.reason.message });
    });
    records.sort((a,b) => Number(b.exactMatch) - Number(a.exactMatch) || b.registeredAt.localeCompare(a.registeredAt));
    hasMore ||= partial && records.length > 20;
    return { serial, records: partial ? records.slice(0,20) : records, partial, hasMore, unavailableForms,
      status: records.length ? 'found' : unavailableForms.length ? 'unavailable' : 'not_found', checkedAt: new Date().toISOString() };
  };
}
