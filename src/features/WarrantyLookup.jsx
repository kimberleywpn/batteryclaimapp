import { useEffect, useId, useRef, useState } from 'react';
import { Input } from 'antd';
import { Search } from 'lucide-react';
import { AppButton } from '../components/AppControls';
import { api } from '../api';
import { formatDisplayDate } from '../utils/claimFormatting';
import './WarrantyLookup.css';

export default function WarrantyLookup({ claim }) {
  const [serialInput, setSerialInput] = useState('');
  const inputId = useId();
  const serial = claim?.serial || serialInput.trim();
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef(null);
  useEffect(() => { setResult(null); setError(''); setBusy(false); return () => active.current?.abort(); }, [claim?.id, serial]);
  async function lookup() {
    if (!serial || busy) return;
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(''); setResult(null);
    const query = claim?.id ? `claimId=${encodeURIComponent(claim.id)}` : `serial=${encodeURIComponent(serial)}`;
    try { const data = await api(`/api/warranty-lookup?${query}`, { signal: controller.signal, timeoutMs: 30000 });
      if (!controller.signal.aborted) setResult(data);
    } catch (error) { if (!controller.signal.aborted) setError(error.message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className={`warranty-lookup${claim ? '' : ' warranty-standalone'}`} aria-label="Warranty Registration">
    {claim ? <div className="warranty-lookup-heading"><h3>Warranty Registration</h3>
      <AppButton className="secondary" loading={busy} disabled={!serial} onClick={lookup}>
        <Search size={15} aria-hidden="true" />{result || error ? 'Check Again' : 'Check Registration'}
      </AppButton>
    </div> : <form className="warranty-search" onSubmit={event => { event.preventDefault(); lookup(); }}>
      <label htmlFor={inputId}>Battery Serial Number</label>
      <div className="warranty-search-controls">
        <Input id={inputId} value={serialInput} placeholder="e.g. Q001619" autoComplete="off" maxLength={60}
          onChange={event => setSerialInput(event.target.value.toUpperCase())} allowClear />
        <AppButton className="primary" htmlType="submit" disabled={!serial} loading={busy} icon={<Search size={16} aria-hidden="true" />}>Search</AppButton>
      </div>
      <p className="warranty-hint">Search Bermaz and MF Power warranty registrations.</p>
    </form>}
    {claim && !result && !error && <p className="warranty-hint">Check {serial} in Bermaz and MF Power registrations.</p>}
    <div role="status" aria-live="polite">
      {busy && <p>Checking both registration forms…</p>}
      {error && <p className="warranty-error">Lookup unavailable: {error}</p>}
      {result?.status === 'not_found' && <p>No matching registration found for {result.serial} in either form.</p>}
      {result?.records.length > 0 && <p className="warranty-found">Registration found · {result.records.length} {result.records.length === 1 ? 'match' : 'matches'}</p>}
      {result?.unavailableForms.length > 0 && <p className="warranty-error">Search incomplete. {result.unavailableForms.map(form => `Form ${form.formId}: ${form.message}`).join(' ')}</p>}
    </div>
    {result?.records.map(record => <article className="warranty-record" key={`${record.formId}-${record.entryId}`}>
      <strong>{record.formName} · Form {record.formId} · Entry {record.entryId}</strong>
      <dl>{[['Serial Number', record.serial], ['Purchase Date', formatDisplayDate(record.purchaseDate)],
        ['Registration Date', formatDisplayDate(record.registeredAt?.slice(0,10))], ['Battery Model',record.batteryModel],
        ['Dealer / Shop',record.dealer], ['Car Model',record.carModel], ['Vehicle Number',record.vehicleNumber],
        ['Mileage (km)',record.mileage], ['Car Production Year',record.productionYear]].filter(([,value]) => value !== '' && value != null && value !== 'Not Recorded').map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {record.proofOfPurchase.map((url,index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">View Proof of Purchase{record.proofOfPurchase.length > 1 ? ` ${index+1}` : ''}</a>)}
    </article>)}
    {result?.status === 'found' && <p className="warranty-hint">Registration confirms a submission exists. Warranty eligibility still needs review.</p>}
  </section>;
}
