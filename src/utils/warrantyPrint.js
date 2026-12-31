import { formatDisplayDate } from './claimFormatting.js';

export function warrantyRegistrationFields(record) {
  return [['Serial Number', record.serial], ['Purchase Date', formatDisplayDate(record.purchaseDate)],
    ['Submission Date', formatDisplayDate(record.registeredAt?.slice(0,10))], ['Battery Model',record.batteryModel],
    ['Dealer / Shop',record.dealer], ['Car Model',record.carModel], ['Vehicle Number',record.vehicleNumber],
    ['Mileage (km)',record.mileage], ['Car Production Year',record.productionYear]]
    .filter(([,value]) => value !== '' && value != null && value !== 'Not Recorded');
}
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function warrantyPrintHtml(record) {
  const fields = warrantyRegistrationFields(record).map(([label,value]) =>
    `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>Warranty Registration - ${escapeHtml(record.serial)}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #111; background: #fff; font: 10pt Arial, sans-serif; }
      .sheet { width: 190mm; max-width: 100%; min-height: 128mm; break-inside: avoid; }
      header { border-bottom: 1px solid #444; padding-bottom: 4mm; }
      h1 { margin: 0 0 2mm; font-size: 15pt; }
      header p { margin: 0; font-size: 10pt; }
      dl { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 4mm 5mm; margin: 5mm 0; }
      dl div { break-inside: avoid; min-width: 0; }
      dt { color: #555; font-size: 8pt; margin-bottom: 1mm; }
      dd { margin: 0; overflow-wrap: anywhere; line-height: 1.35; }
      footer { border-top: 1px solid #bbb; padding-top: 3mm; color: #555; font-size: 8pt; }
    </style></head><body><main class="sheet">
    <header><h1>Warranty Registration</h1><p>Kai Shen Marketing Sdn. Bhd. · ${escapeHtml(record.formName)}</p></header>
    <dl>${fields}</dl>
    <footer>Source: ${escapeHtml(record.formName)} · Form ${escapeHtml(record.formId)} · Entry ${escapeHtml(record.entryId)}</footer>
    </main></body></html>`;
}

export function printWarrantyRegistration(record) {
  const frame = document.createElement('iframe');
  frame.title = `Print warranty registration ${record.serial}`;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;';
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    printWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
    printWindow.focus();
    printWindow.print();
  };
  frame.srcdoc = warrantyPrintHtml(record);
  document.body.appendChild(frame);
}
