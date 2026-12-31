import { autoCountDateSerial, clipboardCell, createAutoCountHeader, createAutoCountRow, richText } from './autoCountClipboard.js';

// Header order and detail columns from the supplied Credit Note spreadsheet.
export const creditNoteHeaderFields = [
  'DebtorCode','DebtorName','InvAddr1','InvAddr2','InvAddr3','InvAddr4','BranchCode','SalesLocation',
  'DocNo','Date','DisplayTerm','SalesAgent','TaxEntityID','CurrencyCode','CurrencyRate','ToTaxCurrencyRate',
  'MemberNo','Description','Ref','RefDocNo','Remark1','Remark2','Remark3','Remark4','Attention','Phone1','Fax1',
  'DeliverAddr1','DeliverAddr2','DeliverAddr3','DeliverAddr4','SalesExemptionNo','Footer1Amt','Footer2Amt',
  'Footer3Amt','UDF_Commisionable','UDF_OrderId','UDF_MpOrderId',
];
export const creditNoteColumns = [
  'ItemCode','PackageCode','PackageDetailItemCode','Description','Desc2','UOM','UserUOM','BatchNo',
  'ProjNo','DeptNo','Qty','FOCQty','UnitPrice','UnitCost','Discount','SubTotal','TaxCode','TaxRate',
  'SalesExemptionNo','AccNo','YourPONo','YourPODate','AddToSubTotal','PrintOut','Location','Numbering','FurtherDescription',
];

export const isCreditNoteClaim = claim => /\bclaim in value\b/i.test(String(claim.admin?.result || ''));

export function creditAmountCents(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, decimal = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2,'0'));
  return cents > 0 ? cents : null;
}

export function createCreditNoteRow(claim) {
  const reference = createAutoCountRow(claim).furtherDescription;
  return {
    caseId: claim.id, caseNumber: claim.caseNumber || claim.crfNo || claim.id, serial: claim.serial || '',
    ItemCode: '', Description: claim.itemDescription || claim.model || '', UOM: '', UserUOM: 'PCS',
    ProjNo: String(claim.itemGroup || '').trim(), Qty: '1', FOCQty: '0', UnitPrice: '', UnitCost: '0',
    TaxRate: '0', AccNo: '625/0000', AddToSubTotal: 'True', PrintOut: 'True', Location: '',
    furtherDescription: [`Serial No : ${claim.serial || ''}`, reference && `Item Ref No : ${reference}`].filter(Boolean).join('\n'),
  };
}

export function createCreditNoteHeader(claims, today) {
  const header = createAutoCountHeader(claims, today);
  return { ...header, Description: 'CLAIM BATTERY', Ref: header.ShipInfo, Remark1: '', UDF_Commisionable: 'True' };
}

export function creditNoteClipboard(rows) {
  const values = rows.map(row => {
    const cents = creditAmountCents(row.UnitPrice);
    if (cents === null) throw new Error('Enter a credit amount greater than zero, with at most 2 decimal places, for every case.');
    if (!String(row.Description || '').trim() || !String(row.AccNo || '').trim()) throw new Error('Enter a description and account number for every credit line.');
    return creditNoteColumns.map(column => {
      if (column === 'FurtherDescription') return richText(row.furtherDescription);
      if (column === 'UnitPrice' || column === 'SubTotal') return (cents / 100).toFixed(2);
      if (column === 'Qty') return '1';
      return row[column] ?? '';
    });
  });
  return [creditNoteColumns,...values].map(row => row.map(clipboardCell).join('\t')).join('\r\n');
}

export function creditNoteDocumentClipboard(header, rows) {
  const dateSerial = autoCountDateSerial(header.Date);
  const master = creditNoteHeaderFields.map(field => [field,field === 'Date' ? dateSerial : header[field] ?? '']
    .map(clipboardCell).join('\t')).join('\r\n');
  return 'AutoCount Accounting Credit Note\r\n\r\n' + master + '\r\n' + creditNoteClipboard(rows);
}
