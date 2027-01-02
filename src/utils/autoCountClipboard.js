// Column order from the user's Delivery Order spreadsheet export.
export const autoCountColumns = [
  "ItemCode", "PackageCode", "PackageDetailItemCode", "Description", "Desc2",
  "UOM", "UserUOM", "BatchNo", "ProjNo", "DeptNo", "Qty", "FOCQty",
  "UnitPrice", "Discount", "SubTotal", "LocalTotalCost", "TaxCode", "TaxRate",
  "SalesExemptionNo", "AccNo", "DeliveryDate", "EstimatedDeliveryDate",
  "Transferable", "YourPONo", "YourPODate", "AddToSubTotal", "PrintOut",
  "Location", "Numbering", "FurtherDescription", "UDF_Returnable",
  "UDF_ReplaceSN", "UDF_WarrantyStatus", "UDF_ReplaceItem", "UDF_Status",
];

export function createAutoCountRow(claim) {
  const result = String(claim.admin?.result || "").trim().toUpperCase();
  const warehouse = claim.warehouse || {};
  const afterChargeResult = String(warehouse.postResult || "").trim()
    || String(warehouse.result || "").trim();
  const testResult = afterChargeResult || String(warehouse.preResult || "").trim();
  const furtherDescription = [
    testResult,
    claim.batteryUsedMonths,
    warehouse.batchCode,
  ].map(value => String(value ?? "").trim()).filter(Boolean).join(" ");
  return {
    caseId: claim.id,
    caseNumber: claim.caseNumber || claim.crfNo || claim.id,
    ItemCode: claim.itemCode || "",
    Description: claim.itemDescription || claim.model || "",
    UOM: "PCS",
    UserUOM: "PCS",
    Qty: "1",
    FOCQty: "0",
    UnitPrice: "0",
    Transferable: "True",
    AddToSubTotal: "True",
    PrintOut: "True",
    Location: "HQ",
    ProjNo: String(claim.itemGroup || "").trim(),
    UDF_Returnable: "False",
    UDF_ReplaceSN: claim.serial || "",
    UDF_WarrantyStatus: result === "DISPOSE" ? "DISPOSED" : result,
    UDF_ReplaceItem: claim.itemDescription || claim.model || "",
    furtherDescription,
  };
}

export function richText(value) {
  const text = String(value || "").replace(/\r\n?/g, "\n");
  if (!text) return "";
  let escaped = "";
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const char = text[index];
    if (char === "\\") escaped += "\\\\";
    else if (char === "{" || char === "}") escaped += "\\" + char;
    else if (char === "\n") escaped += "\\line ";
    else if (char === "\t") escaped += "\\tab ";
    else if (code > 127) escaped += "\\u" + (code > 32767 ? code - 65536 : code) + "?";
    else escaped += char;
  }
  return "{\\rtf1\\ansi\\uc1 " + escaped + "}";
}

export function clipboardCell(value) {
  const text = String(value ?? "");
  return /[\t\r\n"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function autoCountClipboard(rows) {
  const columns = autoCountColumns;
  return [
    columns,
    ...rows.map(row => columns.map(column =>
      column === "FurtherDescription" ? richText(row.furtherDescription) : row[column] ?? "",
    )),
  ].map(row => row.map(clipboardCell).join("\t")).join("\r\n");
}

// Master fields and row positions from the supplied whole-document export.
export const autoCountHeaderFields = [
  "DebtorCode", "DebtorName", "InvAddr1", "InvAddr2", "InvAddr3", "InvAddr4",
  "BranchCode", "SalesLocation", "DocNo", "Date", "DisplayTerm", "SalesAgent",
  "TaxEntityID", "ShipVia", "ShipInfo", "CurrencyCode", "CurrencyRate",
  "ToTaxCurrencyRate", "Description", "Ref", "RefDocNo", "Remark1", "Remark2",
  "Remark3", "Remark4", "Attention", "Phone1", "Fax1", "DeliverAddr1",
  "DeliverAddr2", "DeliverAddr3", "DeliverAddr4", "SalesExemptionNo",
  "Footer1Amt", "Footer2Amt", "Footer3Amt",
];

export function createAutoCountHeader(claims, today) {
  const claim = claims[0] || {};
  const uniqueValue = values => {
    const unique = [...new Set(values.map(value => String(value || "").trim()))];
    return unique.length === 1 ? unique[0] : "";
  };
  return {
    DebtorCode: uniqueValue(claims.map(item => item.debtorCode)),
    DebtorName: claim.customer || claim.dealerName || "",
    BranchCode: claim.branchName || "",
    SalesLocation: "HQ",
    ShipInfo: [...new Set(claims.map(item => String(item.itemGroup || "").trim()).filter(Boolean))].join(", "),
    DocNo: "",
    Date: today,
    SalesAgent: uniqueValue(claims.map(item => item.salesperson)),
    CurrencyCode: "MYR",
    CurrencyRate: "1",
    ToTaxCurrencyRate: "1",
    Description: "WARRANTY",
    RefDocNo: [...new Set(claims.map(item => String(item.crfNo || "").trim()).filter(Boolean))].join(", "),
    Remark1: uniqueValue(claims.map(item => item.admin?.result)).toUpperCase(),
    Footer1Amt: "0", Footer2Amt: "0", Footer3Amt: "0",
  };
}

export function autoCountDateSerial(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Enter a valid document date.");
  const milliseconds = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 10) !== date) {
    throw new Error("Enter a valid document date.");
  }
  return milliseconds / 86400000 + 25569;
}

export function autoCountDocumentClipboard(header, rows) {
  const dateSerial = autoCountDateSerial(header.Date);
  // Excel date serial, matching the Date value in the user's export.
  const master = autoCountHeaderFields.map(field => [
    field, field === "Date" ? dateSerial : header[field] ?? "",
  ].map(clipboardCell).join("\t")).join("\r\n");
  return "AutoCount Accounting Delivery Order\r\n\r\n" + master + "\r\n" + autoCountClipboard(rows);
}
