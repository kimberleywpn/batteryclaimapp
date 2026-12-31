import { useState } from "react";
import { Alert, Input, InputNumber, Modal, Segmented, Select, Table, message } from "antd";
import dayjs from "dayjs";
import { Copy } from "lucide-react";
import { AppButton, AppDatePicker } from "../components/AppControls";
import { autoCountClipboard, autoCountDocumentClipboard, createAutoCountHeader, createAutoCountRow } from "../utils/autoCountClipboard";
import "./AutoCountCopy.css";
import { createCreditNoteHeader, createCreditNoteRow, creditAmountCents, creditNoteClipboard, creditNoteDocumentClipboard, isCreditNoteClaim } from "../utils/creditNoteClipboard";

export default function AutoCountCopy({ claims, onClose }) {
  const [documentType, setDocumentType] = useState(() => claims.length && claims.every(isCreditNoteClaim) ? "credit" : "delivery");
  const isCredit = documentType === "credit";
  const [deliveryRows, setDeliveryRows] = useState(() => claims.map(createAutoCountRow));
  const [creditRows, setCreditRows] = useState(() => claims.map(createCreditNoteRow));
  const [deliveryHeader, setDeliveryHeader] = useState(() => createAutoCountHeader(claims, dayjs().format("YYYY-MM-DD")));
  const [creditHeader, setCreditHeader] = useState(() => createCreditNoteHeader(claims, dayjs().format("YYYY-MM-DD")));
  const rows = isCredit ? creditRows : deliveryRows;
  const setRows = isCredit ? setCreditRows : setDeliveryRows;
  const header = isCredit ? creditHeader : deliveryHeader;
  const setHeader = isCredit ? setCreditHeader : setDeliveryHeader;
  const [mode, setMode] = useState("document");
  const [copying, setCopying] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [referenceToCopy, setReferenceToCopy] = useState("");
  const mixedDocuments = claims.some(isCreditNoteClaim) && !claims.every(isCreditNoteClaim);
  const rowsReady = rows.length > 0 && rows.every(row => isCredit
    ? row.Description.trim() && row.AccNo.trim() && creditAmountCents(row.UnitPrice) !== null
    : row.ItemCode.trim() && row.Description.trim() && row.UDF_ReplaceSN.trim() && row.UDF_WarrantyStatus);
  const headerReady = header.DebtorCode.trim() && dayjs(header.Date).isValid() && header.Date;
  const ready = !mixedDocuments && rowsReady && (mode === "items" || headerReady);
  const clipboardText = !ready ? "" : isCredit
    ? mode === "document" ? creditNoteDocumentClipboard(header, rows) : creditNoteClipboard(rows)
    : mode === "document" ? autoCountDocumentClipboard(header, rows) : autoCountClipboard(rows);
  function headerField(label, name) {
    return <label key={name} className={name === "Remark1" ? "autocount-header-field autocount-remark" : "autocount-header-field"}>
      <span>{label}</span>
      <Input value={header[name] || ""} onChange={event => {
        setManualCopy(false);
        setHeader(current => ({ ...current, [name]: event.target.value }));
      }} />
    </label>;
  }
  function update(caseId, field, value) {
    setManualCopy(false);
    setRows(current => current.map(row => row.caseId === caseId ? { ...row, [field]: value } : row));
  }
  function editable(title, field, width) {
    return {
      title, dataIndex: field, width,
      onCell: () => ({ "data-label": field === "Description" && !isCredit ? "Replacement Description"
        : field === "ItemCode" ? "Replacement Item Code" : title }),
      render: (value, row) => (
        <Input.TextArea autoSize={{ minRows: 1 }} value={value} aria-label={title + " for " + row.caseNumber}
          onChange={event => update(row.caseId, field, event.target.value)} />
      ),
    };
  }
  async function copy() {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(clipboardText);
      message.success(`${isCredit ? "Credit Note" : "Delivery Order"} ${mode === "document" ? "document" : "item rows"} copied`);
    } catch {
      setManualCopy(true);
    } finally {
      setCopying(false);
    }
  }
  async function copyReference() {
    try {
      await navigator.clipboard.writeText(header.RefDocNo);
      message.success("CRF number copied. Paste it into AutoCount's Ref Doc field.");
    } catch {
      setReferenceToCopy(header.RefDocNo);
    }
  }
  return (
    <Modal className="autocount-modal" title="Copy for AutoCount" open onCancel={onClose} width={1200}
      footer={[
        <AppButton key="close" className="secondary" onClick={onClose}>Close</AppButton>,
        <AppButton key="copy" className="primary" disabled={!ready} loading={copying} onClick={copy}>
          <Copy size={16} aria-hidden="true" />
          {mode === "document" ? "Copy Whole Document" : "Copy Item Rows"}
        </AppButton>,
      ]}>
      <div className="autocount-copy">
        <div className="autocount-toolbar">
          <div className="autocount-summary">
            <strong>{claims[0]?.customer || claims[0]?.dealerName}</strong>
            <p>{claims[0]?.branchName || "No Branch Listed"} · {rows.length} {rows.length === 1 ? "battery" : "batteries"}</p>
          </div>
          <Segmented aria-label="AutoCount Copy Mode" value={mode} onChange={value => { setMode(value); setManualCopy(false); }}
            options={[{ value: "document", label: "Whole Document" }, { value: "items", label: "Item Rows" }]} />
        </div>
        <div className="autocount-document-type">
          <label htmlFor="autocount-document-type">Document Type</label>
          <Select id="autocount-document-type" value={documentType} onChange={value => { setDocumentType(value); setManualCopy(false); setReferenceToCopy(""); }}
            options={[{ value: "delivery", label: "Delivery Order" }, { value: "credit", label: "Credit Note" }]} />
        </div>
        <p className="autocount-instruction">In AutoCount’s {isCredit ? "Credit Note" : "Delivery Order"}, use Edit → {mode === "document" ? "Paste Whole Document" : "Paste Item Detail Only"} From Clipboard.</p>
        {mixedDocuments && <Alert type="warning" showIcon message="Select Claim In Value cases separately from Delivery Order cases." />}
        {mode === "document" && <>
          <fieldset className="autocount-section">
            <legend>Customer</legend>
            <div className="autocount-header-grid">
            {headerField("Debtor Code *", "DebtorCode")}
            {headerField("Customer Name", "DebtorName")}
            {headerField("Branch Code", "BranchCode")}
            </div>
          </fieldset>
          <fieldset className="autocount-section">
            <legend>Document Details</legend>
            <div className="autocount-header-grid">
            <label className="autocount-header-field"><span>Document Date *</span>
              <AppDatePicker value={header.Date} onChange={value => { setManualCopy(false); setHeader(current => ({ ...current, Date: value })); }} />
            </label>
            <div className="autocount-header-field">
              {headerField("Document Number", "DocNo")}
              <small className="autocount-hint">Leave blank for AutoCount numbering.</small>
            </div>
            {headerField("Sales Agent Code", "SalesAgent")}
            {headerField("Document Description", "Description")}
            <div className="autocount-header-field">
              <div className="autocount-reference">
                {headerField("Ref Doc / CRF No.", "RefDocNo")}
                <AppButton className="secondary" disabled={!header.RefDocNo.trim()} onClick={copyReference}>
                  <Copy size={14} aria-hidden="true" /> Copy CRF
                </AppButton>
              </div>
              <small className="autocount-hint">Paste this separately into AutoCount’s Ref Doc.</small>
            </div>
            {isCredit ? headerField("Ref / Brand", "Ref") : headerField("Shipping Info / Brand", "ShipInfo")}
            {headerField("Remark 1", "Remark1")}
            </div>
          </fieldset>
          {!headerReady && <p role="status">Enter the AutoCount debtor code and document date before copying the whole document.</p>}
        </>}
        <section className="autocount-item-section" aria-label="Battery Items">
        <h3 className="autocount-section-heading">Items <span>{rows.length}</span></h3>
        <Table className="autocount-items" rowKey="caseId" dataSource={rows} pagination={false} size="small" tableLayout="fixed"
          columns={isCredit ? [
            { title: "Claimed Serial", dataIndex: "serial", width: "12%", onCell: () => ({ "data-label": "Claimed Serial" }) },
            editable("Description", "Description", "25%"),
            editable("Account No.", "AccNo", "12%"),
            { title: "Amount (MYR)", dataIndex: "UnitPrice", width: "12%", onCell: () => ({ "data-label": "Amount (MYR)" }),
              render: (value, row) => <InputNumber stringMode min="0.01" max="9999999999.99" precision={2} controls={false}
                value={value === "" ? null : value} aria-label={`Credit amount for ${row.caseNumber}`} placeholder="Enter amount"
                onChange={amount => update(row.caseId, "UnitPrice", amount == null ? "" : String(amount))} /> },
            editable("Further Description", "furtherDescription", "31%"),
            editable("Proj. No.", "ProjNo", "8%"),
          ] : [
            { title: "Replacement Battery", children: [
              editable("Item Code", "ItemCode", "12%"),
              editable("Description", "Description", "20%"),
            ]},
            { title: "Claimed Battery", children: [
              editable("Replace Item", "UDF_ReplaceItem", "20%"),
              editable("Replace S/N", "UDF_ReplaceSN", "12%"),
            ]},
            { title: "Claim Details", children: [
              { title: "Warranty Status", dataIndex: "UDF_WarrantyStatus", width: "13%",
                onCell: () => ({ "data-label": "Warranty Status" }),
                render: value => value || <strong>Result missing in app</strong> },
              editable("Further Description", "furtherDescription", "16%"),
              editable("Proj. No.", "ProjNo", "7%"),
            ]},
          ]} />
        </section>
        {isCredit && <div className="autocount-credit-total"><span>{rows.length} {rows.length === 1 ? "credit line" : "credit lines"} · Quantity 1 each</span>
          <strong>Total MYR {(rows.reduce((total,row) => total + (creditAmountCents(row.UnitPrice) ?? 0), 0) / 100).toFixed(2)}</strong></div>}
        {!rowsReady && <p role="status">{isCredit ? "Enter an amount greater than zero, a description and an account number for every case." : "Enter a new item code and description for each case before copying."}</p>}
        {!isCredit && rows.some(row => !row.UDF_WarrantyStatus) && <Alert type="warning" showIcon
          message="A selected case has no result. Save its result in Admin Process and reopen this preview." />}
        {manualCopy && <div role="status">
          <p>Clipboard access was unavailable. Select and copy all the text below.</p>
          <Input.TextArea aria-label="AutoCount clipboard text" readOnly rows={5}
            value={clipboardText} onFocus={event => event.target.select()} />
        </div>}
        {referenceToCopy && <div role="status">
          <p>Select and copy this CRF number into AutoCount's Ref Doc field.</p>
          <Input aria-label="CRF number to copy" readOnly value={referenceToCopy}
            onFocus={event => event.target.select()} />
        </div>}

      </div>
    </Modal>
  );
}
