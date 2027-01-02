import { useEffect, useId, useRef, useState } from 'react';
import { Input } from 'antd';
import { ChevronDown, Printer, Search } from 'lucide-react';
import { AppButton } from '../components/AppControls';
import { api } from '../api';
import { formatDisplayDate } from '../utils/claimFormatting';
import { printWarrantyRegistration, warrantyRegistrationFields } from '../utils/warrantyPrint';
import './WarrantyLookup.css';


function RegistrationDetails({ record }) {
  return <article className="warranty-record">
      <strong>{record.formName} · Form {record.formId} · Entry {record.entryId}</strong>
      <dl>{warrantyRegistrationFields(record).map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <div className="warranty-record-actions">
      <div>
      {record.proofOfPurchase.map((url,index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">View Proof of Purchase{record.proofOfPurchase.length > 1 ? ` ${index+1}` : ''}</a>)}
      </div>
      <AppButton className="secondary" icon={<Printer size={15} aria-hidden="true" />}
        onClick={() => printWarrantyRegistration(record)}>Print</AppButton>
      </div>
    </article>;
}

export default function WarrantyLookup({ claim }) {
  const [serialInput, setSerialInput] = useState(claim?.serial || '');
  const [expandedEntry, setExpandedEntry] = useState(null);
  const inputId = useId();
  const serial = serialInput.trim();
  const validSerial = /^[A-Z0-9 -]{4,60}$/i.test(serial) && serial.replace(/[\s-]/g, '').length >= 4;
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef(null);
  useEffect(() => { setResult(null); setError(''); setBusy(false); setExpandedEntry(null); return () => active.current?.abort(); }, [claim?.id, serial]);
  async function lookup() {
    if (!validSerial || busy) return;
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(''); setResult(null); setExpandedEntry(null);
    const query = new URLSearchParams({ serial, mode: 'partial', searchBy: 'all', ...(claim?.id ? { claimId: claim.id } : {}) });
    try { const data = await api(`/api/warranty-lookup?${query}`, { signal: controller.signal, timeoutMs: 30000 });
      if (!controller.signal.aborted) setResult(data);
    } catch (error) { if (!controller.signal.aborted) setError(error.message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className={`warranty-lookup${claim ? '' : ' warranty-standalone'}`} aria-label="Warranty Registration">
    {claim && <div className="warranty-lookup-heading"><h3>Warranty Registration</h3></div>}
    <form className="warranty-search" onSubmit={event => { event.preventDefault(); lookup(); }}>
      <label htmlFor={inputId}>Battery Serial Number / Car Plate</label>
      <div className="warranty-search-controls">
        <Input id={inputId} value={serialInput} placeholder="Serial number or car plate (min. 4 characters)" autoComplete="off" maxLength={60}
          onChange={event => setSerialInput(event.target.value.toUpperCase())} allowClear />
        <AppButton className="primary" htmlType="submit" disabled={!validSerial} loading={busy} icon={<Search size={16} aria-hidden="true" />}>Search</AppButton>
      </div>
    </form>
    <div role="status" aria-live="polite">
      {busy && <p>Checking both registration forms…</p>}
      {error && <p className="warranty-error">Lookup unavailable: {error}</p>}
      {result?.status === 'not_found' && <p>No matching registration found for {result.query || result.serial}.</p>}
      {result?.records.length > 0 && <p className={result.partial ? 'warranty-candidates-note' : 'warranty-found'}>
        {result.partial ? 'Possible registrations' : 'Registration found'} · {result.records.length} {result.partial ? 'shown' : result.records.length === 1 ? 'match' : 'matches'}
      </p>}
      {result?.hasMore && <p className="warranty-hint">More registrations may match. Enter more of the serial number or car plate to narrow the results. Showing up to 20.</p>}
      {result?.unavailableForms.length > 0 && <p className="warranty-error">Search incomplete. {result.unavailableForms.map(form => `Form ${form.formId}: ${form.message}`).join(' ')}</p>}
    </div>
    {result?.partial && result.records.length > 0 && <div className="warranty-candidates" aria-label="Matching registrations">
      {result.records.map(record => {
        const key = `${record.formId}-${record.entryId}`;
        const expanded = expandedEntry === key;
        const detailsId = `${inputId}-details-${key}`;
        return <div className="warranty-candidate-item" key={key}>
        <button type="button" className="warranty-candidate" aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined}
          onClick={() => setExpandedEntry(current => current === key ? null : key)}>
          <span className="warranty-candidate-serial"><strong>{record.serial || 'Serial not recorded'}</strong>{record.vehicleNumber && <small>Plate: {record.vehicleNumber}</small>}<small>{record.formName}{record.exactMatch ? record.matchType === 'plate' ? ' · Exact plate match' : ' · Exact match' : ''}</small></span>
          <span>{record.batteryModel || '—'}<small>Purchased {formatDisplayDate(record.purchaseDate)}</small></span>
          <span>{record.dealer || '—'}<small>Submitted {formatDisplayDate(record.registeredAt?.slice(0,10))}</small></span>
          <span className="warranty-candidate-action">{expanded ? 'Hide Details' : 'View Details'}<ChevronDown size={15} aria-hidden="true" className={expanded ? 'expanded' : ''} /></span>
        </button>
        {expanded && <div id={detailsId}><RegistrationDetails record={record} /></div>}
        </div>;
      })}
    </div>}
    {!result?.partial && result?.records.map(record => <RegistrationDetails key={`${record.formId}-${record.entryId}`} record={record} />)}

  </section>;
}
