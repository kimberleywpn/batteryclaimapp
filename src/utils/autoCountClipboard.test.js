import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { autoCountColumns, autoCountClipboard, createAutoCountRow,
  createAutoCountHeader, autoCountDocumentClipboard } from "./autoCountClipboard.js";

test("AutoCount rows keep old serials in Replace S/N and preserve the supplied column order", () => {
  const row = createAutoCountRow({
    id: "claim-1", serial: "000123", itemDescription: "Old battery",
    admin: { replaceSerialNo: "NEW999", replaceItem: "New battery", result: "Compensation Of Claims" },
  });
  row.ItemCode = "BB00018";
  row.furtherDescription = 'Long\nreference\twith "quotes" and {braces} 中文';
  row.UDF_ReplaceItem = 'Old\tbattery\n"quoted"';
  const text = autoCountClipboard([row, { ...row, caseId: "claim-2" }]);
  const workbook = XLSX.read(text, { type: "string", raw: true, FS: "\t" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  assert.deepEqual(values[0], autoCountColumns);
  assert.equal(values.length, 3);
  assert.equal(values[1][31], "000123");
  assert.equal(row.UDF_WarrantyStatus, "COMPENSATION OF CLAIMS");
  assert.equal(values[1][32], "COMPENSATION OF CLAIMS");
  assert.equal(values[1][33], row.UDF_ReplaceItem);
  assert.match(values[1][29], /\\line /);
  assert.ok(!text.includes("NEW999"));
  assert.equal(values[1][10], "1");
  assert.equal(values[1][12], "0");
});

test("blank new serials use the original sample columns", () => {
  const row = createAutoCountRow({ id: "claim-1", serial: "000123" });
  assert.equal(autoCountClipboard([row]).split("\r\n")[0], autoCountColumns.join("\t"));
});

test("Delivery Order print and other Boolean flags use AutoCount text values in both copy modes", () => {
  const claim = { id: "printable", itemCode: "BB00018", serial: "000123", debtorCode: "D1" };
  const row = createAutoCountRow(claim);
  const expected = { Transferable: "True", AddToSubTotal: "True", PrintOut: "True", UDF_Returnable: "False" };
  const header = createAutoCountHeader([claim], "2027-01-02");
  for (const text of [autoCountClipboard([row]), autoCountDocumentClipboard(header, [row])]) {
    const book = XLSX.read(text, { type: "string", raw: true, FS: "\t" });
    const values = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: "" });
    const headerIndex = values.findIndex(cells => cells[0] === "ItemCode");
    const cells = values[headerIndex + 1];
    for (const [field, value] of Object.entries(expected)) assert.equal(cells[autoCountColumns.indexOf(field)], value, field);
    assert.equal(cells[autoCountColumns.indexOf("Qty")], "1");
    assert.equal(cells[autoCountColumns.indexOf("UnitPrice")], "0");
  }
});

test("whole document matches the supplied header layout and retains all item rows", () => {
  const claims = [
    { id: "1", debtorCode: "30B/0034", customer: "BERMAZ", branchName: "SETIA ALAM",
      salesperson: "GKS", crfNo: "CRF1", serial: "000123", admin: { result: "Compensation Of Claims" } },
    { id: "2", debtorCode: "30B/0034", customer: "BERMAZ", branchName: "SETIA ALAM",
      salesperson: "GKS", crfNo: "CRF2", serial: "000124", admin: { result: "Compensation Of Claims" } },
  ];
  const header = createAutoCountHeader(claims, "2026-12-29");
  header.Remark1 = 'Long\nremark\twith "quotes"';
  const text = autoCountDocumentClipboard(header, claims.map(createAutoCountRow));
  const workbook = XLSX.read(text, { type: "string", raw: true, FS: "\t" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  assert.equal(values[0][0], "AutoCount Accounting Delivery Order");
  assert.deepEqual(values[2].slice(0, 2), ["DebtorCode", "30B/0034"]);
  assert.deepEqual(values[8].slice(0, 2), ["BranchCode", "SETIA ALAM"]);
  assert.equal(values[10][1], "");
  assert.deepEqual(values[11].slice(0, 2), ["Date", "46385"]);
  assert.equal(values[22][1], "CRF1, CRF2");
  assert.deepEqual(values[21].slice(0, 2), ["Ref", ""]);
  assert.equal(values[23][1], header.Remark1);
  assert.deepEqual(values[38], autoCountColumns);
  assert.equal(values[39][31], "000123");
  assert.equal(values[40][31], "000124");
  assert.throws(() => autoCountDocumentClipboard({ Date: "2026-02-30" }, []), /valid document date/);
});

test("Ref Doc copies distinct CRF numbers and Shipping Info copies the app brand", () => {
  const claims = [
    { crfNo: " CRF2612-0208 ", caseNumber: "WAC2612-0345", itemGroup: "BB" },
    { crfNo: "CRF2612-0208", caseNumber: "WAC2612-0346", itemGroup: "BB" },
  ];
  const header = createAutoCountHeader(claims, "2026-12-31");
  assert.equal(header.RefDocNo, "CRF2612-0208");
  assert.equal(header.ShipInfo, "BB");
  const lines = autoCountDocumentClipboard(header, claims.map(createAutoCountRow)).split("\r\n");
  assert.equal(lines[16], "ShipInfo\tBB");
  assert.equal(lines[22], "RefDocNo\tCRF2612-0208");
  assert.equal(lines[21], "Ref\t");
  const details = autoCountClipboard(claims.map(createAutoCountRow)).split("\r\n");
  assert.ok(!details.join("\n").includes("CRF2612-0208"));
  assert.equal(details[1].split("\t")[29], "");
  assert.equal(details[1].split("\t")[8], "BB");
  assert.equal(details[2].split("\t")[8], "BB");
  assert.equal(createAutoCountHeader([{ caseNumber: "WAC123" }], "2026-12-31").RefDocNo, "");
});

test("new item code and description default to the claimed battery", () => {
  const row = createAutoCountRow({
    id: "claim-1",
    itemCode: "BB00018",
    itemDescription: "SE 115D23L EFB Q-85L BERMAZ MF BATTERY",
    admin: { replaceItem: "Different item from a previous settlement" },
  });
  assert.equal(row.ItemCode, "BB00018");
  assert.equal(row.Description, row.UDF_ReplaceItem);
  assert.equal(row.Description, "SE 115D23L EFB Q-85L BERMAZ MF BATTERY");
});

test("Dispose maps to the AutoCount DISPOSED warranty status", () => {
  const row = createAutoCountRow({ id: "disposed-claim", admin: { result: "Dispose" } });
  assert.equal(row.UDF_WarrantyStatus, "DISPOSED");
  const cells = autoCountClipboard([row]).split("\r\n")[1].split("\t");
  assert.equal(cells[32], "DISPOSED");
});

test("Further Description uses after-charge result, used months and battery code", () => {
  const row = createAutoCountRow({
    id: "claim-1", batteryUsedMonths: "20",
    warehouse: { postResult: " RP ", preResult: "R", batchCode: " 5AKJ25 " },
  });
  assert.equal(row.furtherDescription, "RP 20 5AKJ25");
  const cells = autoCountClipboard([row]).split("\r\n")[1].split("\t");
  assert.equal(cells[29], "{\\rtf1\\ansi\\uc1 RP 20 5AKJ25}");
});

test("Further Description falls back to pre-charge result and preserves zero used months", () => {
  const claim = {
    id: "claim-1", batteryUsedMonths: 0,
    warehouse: { postResult: " ", preResult: "R", batchCode: "5AKJ25" },
  };
  assert.equal(createAutoCountRow(claim).furtherDescription, "R 0 5AKJ25");
  claim.warehouse.result = "Legacy After Charge";
  assert.equal(createAutoCountRow(claim).furtherDescription, "Legacy After Charge 0 5AKJ25");
  assert.equal(createAutoCountRow({ id: "empty" }).furtherDescription, "");
});
