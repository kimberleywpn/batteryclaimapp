import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Cascader, Checkbox, Collapse, Form, Image, Input, message, Modal, notification, Select, Spin, Upload as AntUpload } from "antd";
import { Camera, Paperclip, Plus, Save, Search as SearchIcon, X } from "lucide-react";
import dayjs from "dayjs";
import { api } from "../api";
import { advanceFieldOnEnter, AppButton, AppDatePicker, AppFieldInput, SearchInput, TextArea } from "../components/AppControls";
import { completedMonthsBetween, shown, titleCase } from "../utils/claimFormatting";
import { AttachmentLinkEditor, RemarksContent } from "../components/RemarkLinks";
import { attachmentLinkRows, attachmentLinksMaxLength, remarksMaxLength } from "../utils/remarkLinks";
import { stockTypeLabel, stockTypeOptions } from "../utils/stockGrouping";
import WarrantyLookup from "./WarrantyLookup";

const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

const emptyIntake = {
  serial: "",
  claimDate: new Date().toISOString().slice(0, 10),
  crfNo: "",
  customer: "",
  dealerName: "",
  branchName: "",
  debtorCode: "",
  itemGroup: "",
  area: "",
  model: "",
  salesperson: "",
  invoiceNo: "",
  invoiceDate: "",
  itemDescription: "",
  itemCode: "",
  batteryUsedMonths: "",
};

function customerCascaderOptions(records = []) {
  const companies = new Map();
  records.forEach((row, index) => {
    const customerName = row.customerName || row.dealerName || "";
    if (!customerName) return;
    const companyKey = `customer:${row.debtorCode || customerName}`;
    if (!companies.has(companyKey)) {
      companies.set(companyKey, {
        value: companyKey,
        label: customerName,
        children: [],
      });
    }
    const branchLabel = [row.branchName, row.branchDisplayName]
      .filter(Boolean)
      .join(" - ") || "Main Account";
    companies.get(companyKey).children.push({
      value: `branch:${row.branchName || "main"}:${index}`,
      label: branchLabel,
      customerName,
      ...row,
    });
  });
  return [...companies.values()];
}

export function ClaimForm({ claim, claims = [], onClose, onSaved }) {
  const initialValues = claim
    ? Object.fromEntries(
        Object.keys(emptyIntake).map((key) => [key, claim[key] ?? ""]),
      )
    : emptyIntake;
  const [formApi] = Form.useForm();
  const [lookupState, setLookupState] = useState("");
  const [customerOptions, setCustomerOptions] = useState(() => customerCascaderOptions(claim ? [claim] : []));
  const [customerPath, setCustomerPath] = useState(() => claim?.customer
    ? [`customer:${claim.debtorCode || claim.customer}`, `branch:${claim.branchName || "main"}:0`]
    : []);
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lookupRequest = useRef(null);
  const customerLookupRequest = useRef(null);
  const customerLookupTimer = useRef(null);
  const monthsManuallyEdited = useRef(Boolean(claim?.batteryUsedMonths));
  const enteredSerial = Form.useWatch("serial", formApi);
  const duplicateClaims = useMemo(() => {
    const serial = String(enteredSerial || "").trim().toUpperCase();
    if (!serial) return [];
    return claims.filter(
      (item) =>
        item.id !== claim?.id &&
        String(item.serial || "").trim().toUpperCase() === serial,
    );
  }, [claims, claim?.id, enteredSerial]);
  useEffect(() => () => {
    lookupRequest.current?.abort();
    customerLookupRequest.current?.abort();
    clearTimeout(customerLookupTimer.current);
  }, []);
  async function lookup() {
    const serial = String(formApi.getFieldValue("serial") || "").trim();
    if (!serial) return;
    lookupRequest.current?.abort();
    const controller = new AbortController();
    lookupRequest.current = controller;
    setLookupState("Looking Up Serial Number...");
    setError("");
    try {
      const result = await api(
        `/api/serial-lookup?serial=${encodeURIComponent(serial)}`,
        { signal: controller.signal },
      );
      if (
        controller.signal.aborted ||
        serial !== String(formApi.getFieldValue("serial") || "").trim()
      )
        return;
      const row = result.records?.[0];
      if (!row)
        return setLookupState(
          "No Matching Record. Enter The Details Manually.",
        );
      const current = formApi.getFieldsValue(true);
      monthsManuallyEdited.current = false;
      const invoiceDate = String(row.invoiceDate || current.invoiceDate).slice(
        0,
        10,
      );
      formApi.setFieldsValue({
        crfNo: row.crfNo || current.crfNo,
        customer: row.customerName || current.customer,
        dealerName: row.dealerName || current.dealerName,
        branchName: row.branchName || current.branchName,
        debtorCode: row.debtorCode || current.debtorCode,
        itemGroup: row.itemGroup || current.itemGroup,
        area: row.area || current.area,
        model: row.batteryModel || current.model,
        salesperson: row.salesAgent || current.salesperson,
        invoiceNo: row.invoiceNo || current.invoiceNo,
        invoiceDate,
        batteryUsedMonths: completedMonthsBetween(
          invoiceDate,
          current.claimDate,
        ),
        itemDescription: row.itemDescription || current.itemDescription,
        itemCode: row.itemCode || current.itemCode,
      });
      const lookupOptions = customerCascaderOptions([row]);
      setCustomerOptions(lookupOptions);
      setCustomerPath(lookupOptions[0]
        ? [lookupOptions[0].value, lookupOptions[0].children[0].value]
        : []);
      setLookupState(row.invoiceNo
        ? "Invoice Details Found. All Fields Remain Editable."
        : "CRF Details Found. All Fields Remain Editable.");
    } catch (err) {
      if (err.name === "AbortError") return;
      setLookupState("");
      setError(err.message);
    } finally {
      if (lookupRequest.current === controller) lookupRequest.current = null;
    }
  }
  function searchCustomers(value) {
    clearTimeout(customerLookupTimer.current);
    customerLookupRequest.current?.abort();
    const search = String(value || "").trim();
    if (search.length < 2) {
      setCustomerLookupLoading(false);
      return;
    }
    setCustomerLookupLoading(true);
    customerLookupTimer.current = setTimeout(async () => {
      const controller = new AbortController();
      customerLookupRequest.current = controller;
      try {
        const result = await api(
          `/api/customer-lookup?search=${encodeURIComponent(search)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setCustomerOptions(customerCascaderOptions(result.records || []));
      } catch (err) {
        if (err.name !== "AbortError") setError(err.message);
      } finally {
        if (customerLookupRequest.current === controller) {
          customerLookupRequest.current = null;
          setCustomerLookupLoading(false);
        }
      }
    }, 300);
  }
  function selectCustomer(path, selectedOptions) {
    const option = selectedOptions.at(-1);
    setCustomerPath(path || []);
    if (!option) {
      formApi.setFieldsValue({
        customer: "",
        dealerName: "",
        branchName: "",
        debtorCode: "",
        area: "",
        salesperson: "",
      });
      return;
    }
    formApi.setFieldsValue({
      customer: option.customerName || option.dealerName || "",
      dealerName: option.dealerName || "",
      branchName: option.branchName || "",
      debtorCode: option.debtorCode || "",
      area: option.area || "",
      salesperson: option.salesAgent || "",
    });
  }
  async function submit() {
    setBusy(true);
    setError("");
    const data = { ...emptyIntake, ...formApi.getFieldsValue(true) };
    try {
      const result = claim
        ? await api(`/api/claims/${claim.id}/intake`, {
            method: "PUT",
            body: JSON.stringify({ version: claim.version, data }),
          })
        : await api("/api/claims", {
            method: "POST",
            body: JSON.stringify(data),
          });
      message.success(claim ? "Claim Information Saved" : "Claim Created");
      onSaved(result.claim);
      onClose();
    } catch (err) {
      if (!err?.errorFields) setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const field = (label, name, { wide, span, rowStart, type, required, ...options } = {}) => (
    <Form.Item
      className={[wide && "wide", span === 2 && "span-2", rowStart && "row-start"].filter(Boolean).join(" ")}
      label={label}
      name={name}
      required={required}
      rules={required ? [{ required: true, message: `Enter ${label}.` }] : []}
      normalize={
        type === "date" || type === "number"
          ? undefined
          : (value) => String(value || "").toUpperCase()
      }
    >
      {type === "date" ? (
        <AppDatePicker required={required} />
      ) : (
        <AppFieldInput name={name} type={type} {...options} />
      )}
    </Form.Item>
  );
  return (
    <Modal
      className="workflow-modal claim-intake-modal"
      open
      footer={null}
      closable={false}
      width={820}
      onCancel={() => !busy && onClose()}
      mask={{ closable: !busy }}
      destroyOnHidden
    >
      <Form
        className="data-dialog claim-intake-form"
        form={formApi}
        initialValues={initialValues}
        layout="vertical"
        noValidate
        onFinish={submit}
        onKeyDown={advanceFieldOnEnter}
        onValuesChange={(changed, values) => {
          if ("batteryUsedMonths" in changed) monthsManuallyEdited.current = true;
          if ("serial" in changed && lookupRequest.current) {
            lookupRequest.current.abort();
            lookupRequest.current = null;
            setLookupState("");
          }
          if (!monthsManuallyEdited.current && ("invoiceDate" in changed || "claimDate" in changed)) {
            formApi.setFieldValue(
              "batteryUsedMonths",
              completedMonthsBetween(values.invoiceDate, values.claimDate),
            );
          }
        }}
      >
        <AppButton
          type="button"
          className="sticky-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </AppButton>
        <div className="dialog-title">
          <span className="eyebrow">Claim Intake</span>
          <h2>{claim ? "Edit Claim Information" : "Report Battery Claim"}</h2>
        </div>
        <div className="form-layout">
          <Form.Item
            className="serial-lookup-field"
            label="Battery Serial Number"
            name="serial"
            required
            normalize={(value) => String(value || "").toUpperCase()}
            rules={[
              { required: true, message: "Enter Battery Serial Number." },
            ]}
          >
            <SearchInput
              className="app-search-input serial-search"
              onSearch={lookup}
              enterButton={<SearchIcon size={17} />}
              allowClear
              maxLength={100}
              autoFocus
            />
          </Form.Item>
          {field("Report Date", "claimDate", {
            type: "date",
            required: true,
          })}
          {field("CRF No.", "crfNo")}
          {field("Area", "area")}
          {lookupState && (
            <Alert
              className="app-alert lookup-state wide"
              type={
                lookupState.startsWith("Invoice Details Found") || lookupState.startsWith("CRF Details Found")
                  ? "success"
                  : lookupState.startsWith("No Matching Record")
                    ? "warning"
                    : "info"
              }
              showIcon
              message={lookupState}
            />
          )}
          {duplicateClaims.length > 0 && (
            <Alert
              className="app-alert duplicate-claim-warning wide"
              type="warning"
              showIcon
              message={`Duplicate Serial Warning: ${duplicateClaims.length} Existing Claim${duplicateClaims.length === 1 ? "" : "s"} Found`}
              description={duplicateClaims
                .slice(0, 3)
                .map(
                  (item) =>
                    `${(item.caseNumber || item.id || "").startsWith("HIST-") ? item.crfNo || item.serial : item.caseNumber || item.id} | ${shown(item.claimDate)} | ${titleCase(item.status)}`,
                )
                .join("\n")}
            />
          )}
          <Form.Item className="row-start customer-field span-2" label="Customer Name" required>
            <Form.Item
              name="customer"
              noStyle
              normalize={(value) => String(value || "").toUpperCase()}
              rules={[{ required: true, message: "Select Customer Name." }]}
            >
              <Input type="hidden" />
            </Form.Item>
            <Cascader
              className="app-filter-cascader customer-lookup-select"
              options={customerOptions}
              value={customerPath}
              onChange={selectCustomer}
              onSearch={searchCustomers}
              expandTrigger="hover"
              popupClassName="customer-lookup-popup"
              showSearch={{
                filter: (inputValue, path) => {
                  const haystack = path.map((option) => option.label).join(" ").toLowerCase();
                  return inputValue.toLowerCase().split(/\s+/).filter(Boolean)
                    .every((term) => haystack.includes(term));
                },
              }}
              allowClear
              popupMatchSelectWidth={520}
              notFoundContent={customerLookupLoading ? "Searching..." : null}
              placeholder="Type To Search Customers"
              displayRender={(labels) => labels[0] || ""}
            />
          </Form.Item>
          {field("Branch Code", "branchName", { span: 2 })}
          {field("Sales Agent", "salesperson", { required: true, rowStart: true })}
          {field("Invoice No.", "invoiceNo")}
          {field("Invoice Date", "invoiceDate", { type: "date" })}
          {field("Battery Used Months", "batteryUsedMonths", {
            type: "number",
            min: 0,
            precision: 0,
          })}
          {field("Brand", "itemGroup", { rowStart: true })}
          {field("Battery Model", "model", { required: true })}
          {field("Item Description", "itemDescription", { span: 2 })}
        </div>
        {error && (
          <Alert className="app-alert" type="error" showIcon message={error} />
        )}
        <div className="dialog-actions">
          <AppButton className="secondary" onClick={onClose}>
            Cancel
          </AppButton>
          <AppButton className="primary" htmlType="submit" loading={busy}>
            {busy ? "Saving..." : claim ? "Save Changes" : "Create Claim"}
          </AppButton>
        </div>
      </Form>
    </Modal>
  );
}

const adminResults = [
  "Compensation Of Claims",
  "Claim In Value",
  "Claim In Value (Loyalty Compensation)",
  "Loyalty Compensation",
  "Recharge & Returned (After Service)",
  "Recharged & Returned (New Battery)",
  "Reject & Return",
  "Rejected With Special Political Claim",
  "Rejected With Special Political Claim In Value",
  "Dispose",
];
const adminFieldNames = [
  "keepForStock",
  "stockReceivedDate",
  "stockType",
  "result",
  "wanNo",
  "replaceItem",
  "replaceSerialNo",
  "settleDate",
  "pendingReason",
  "claimDate",
  "batteryInstalledDate",
  "carModel",
  "vehicleRegistrationNo",
  "vehicleRegistrationDate",
  "mileage1",
  "mileage2",
  "directReplacedSerialNo",
  "remarks1",
  "attachmentLinks",
];
const excludesReplacementItem = (result) => /return|reject/i.test(String(result || ""));

export function AdminProcess({ claim, onClose, onSaved, nextClaim, onNext, readOnly = false }) {
  const initialValues = Object.fromEntries(
    adminFieldNames.map((name) => [name, claim.admin?.[name] || ""]),
  );
  const [formApi] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [attachmentLoading, setAttachmentLoading] = useState(true);
  const [attachmentsReady, setAttachmentsReady] = useState(false);
  const [attachmentLoadError, setAttachmentLoadError] = useState("");
  const [attachmentReload, setAttachmentReload] = useState(0);
  const [attachmentsPreparing, setAttachmentsPreparing] = useState(0);
  const attachmentTasks = useRef(0);
  const [attachments, setAttachments] = useState([]);
  const [previewImage, setPreviewImage] = useState("");
  const [wanLookupLoading, setWanLookupLoading] = useState(false);
  const [wanMatches, setWanMatches] = useState([]);
  const [linkedStock, setLinkedStock] = useState(null);
  const [stockLoading, setStockLoading] = useState(Boolean(claim.admin?.stockItemId));
  const [stockError, setStockError] = useState("");
  const [error, setError] = useState("");
  const selectedResult = Form.useWatch("result", formApi);
  const attachmentLinks = Form.useWatch("attachmentLinks", formApi);
  const keepForStock = Form.useWatch("keepForStock", formApi) === "yes";
  const stockItemId = claim.admin?.stockItemId;
  useEffect(() => {
    const controller = new AbortController();
    setLinkedStock(null); setStockError(""); setStockLoading(Boolean(stockItemId));
    if (!stockItemId) return () => controller.abort();
    api(`/api/battery-stock/${stockItemId}`, { signal: controller.signal })
      .then(({ item }) => {
        if (controller.signal.aborted) return;
        setLinkedStock(item);
        formApi.setFieldValue("keepForStock", item.state === "cancelled" ? "" : "yes");
        if (item.state === "cancelled") {
          formApi.setFieldValue("stockReceivedDate", "");
          formApi.setFieldValue("stockType", "");
        }
      })
      .catch(err => { if (err.name !== "AbortError") setStockError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setStockLoading(false); });
    return () => controller.abort();
  }, [stockItemId, formApi]);
  const replacementItemExcluded = excludesReplacementItem(selectedResult);
  useEffect(() => {
    if (replacementItemExcluded) formApi.setFieldValue("replaceItem", "");
  }, [formApi, replacementItemExcluded]);
  useEffect(() => {
    let active = true;
    setAttachmentLoading(true);
    setAttachmentsReady(false);
    setAttachmentLoadError("");
    api(`/api/claims/${claim.id}/attachments`)
      .then((result) => {
        if (!active) return;
        setAttachments(result.attachments || []);
        setAttachmentsReady(true);
      })
      .catch((err) => active && setAttachmentLoadError(err.message))
      .finally(() => active && setAttachmentLoading(false));
    return () => { active = false; };
  }, [claim.id, attachmentReload]);
  const approvalStatus =
    claim.approval?.decision === "approved"
      ? "Approved"
      : claim.approval?.decision === "review_requested"
        ? "Review Requested"
        : claim.status === "sales"
          ? "Pending Approval"
          : "Not Sent";
  const settlement =
    claim.status === "settlement" || claim.status === "complete";
  function applyWanDetails(record) {
    formApi.setFieldsValue({
      wanNo: record.wanNo || "",
      replaceItem: replacementItemExcluded ? "" : record.replaceItem || "",
      replaceSerialNo: record.replaceSerialNo || "",
      settleDate: record.settleDate || "",
    });
    setWanMatches([]);
    notification.success({
      message: "WAN Details Filled",
      description: `${record.wanNo || "Selected WAN"} Was Applied To The Settlement.`,
      placement: "topRight",
    });
  }
  async function findWanDetails() {
    setError("");
    try {
      setWanLookupLoading(true);
      const result = await api(`/api/wan-lookup?serial=${encodeURIComponent(claim.serial)}`);
      const records = result.records || [];
      if (!records.length) {
        notification.info({
          message: "No WAN Record Found",
          description: `No WAN Details Were Found For ${claim.serial}.`,
          placement: "topRight",
        });
      } else if (records.length === 1) {
        applyWanDetails(records[0]);
      } else {
        setWanMatches(records);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setWanLookupLoading(false);
    }
  }
  async function save(action, advance = false) {
    setError("");
    if (stockLoading) {
      setError("Wait For Battery Stock To Finish Loading.");
      return;
    }
    if (attachmentLoading) {
      setError("Wait For Supporting Documents To Finish Loading.");
      return;
    }
    if (!attachmentsReady) {
      setError("Reload Supporting Documents Before Saving. Your Existing Files Have Not Been Changed.");
      return;
    }
    if (attachmentTasks.current > 0) {
      setError("Wait For Supporting Documents To Finish Processing.");
      return;
    }
    const data = formApi.getFieldsValue(true);
    const missing = [];
    if (action === "submit") {
      const warehouseMissing = missingRequiredFields(claim.warehouse || {}, warehouseRequiredFields);
      if (warehouseMissing.length) {
        missing.push(`Warehouse Data: ${warehouseMissing.map(([, label]) => label).join(", ")}`);
      }
    }
    if (action === "complete") {
      if (isBlank(data.result)) missing.push("Result");
      if (isBlank(data.settleDate)) missing.push("Settle Date");
    }
    if (data.keepForStock === "yes" && (!linkedStock || linkedStock.state === "cancelled") && !data.stockType) missing.push("Stock Type");
    if (missing.length) {
      const formErrors = [];
      if (missing.includes("Result")) formErrors.push({ name: "result", errors: ["Select A Result."] });
      if (missing.includes("Settle Date")) formErrors.push({ name: "settleDate", errors: ["Enter Settle Date."] });
      if (missing.includes("Stock Type")) formErrors.push({ name: "stockType", errors: ["Choose Test Battery or Serviced Battery."] });
      if (formErrors.length) formApi.setFields(formErrors);
      setError(`${action === "submit" ? "Cannot Send For Approval" : action === "complete" ? "Cannot Complete Claim" : "Cannot Save Admin Details"}. Complete: ${missing.join("; ")}.`);
      return;
    }
    try {
      setBusy(true);
      if (excludesReplacementItem(data.result)) data.replaceItem = "";
      const result = await api(`/api/claims/${claim.id}/admin`, {
        method: "PUT",
        body: JSON.stringify({ version: claim.version, action, data, files: attachments, ...(linkedStock?.state === "cancelled" && data.keepForStock === "yes" ? { stockReentry: { itemId: linkedStock.id, version: linkedStock.version } } : {}) }),
      });
      if (action === "submit") {
        message.success("Sent For Approval");
      } else {
        message.success("Admin Details Saved");
      }
      onSaved(result.claim);
      if (advance && nextClaim && onNext) onNext(nextClaim);
      else onClose();
    } catch (err) {
      if (!err?.errorFields) setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const input = (label, name, { type, rules, ...props } = {}) => (
    <Form.Item
      label={label}
      name={name}
      rules={rules}
      normalize={
        type === "date" || type === "number"
          ? undefined
          : (value) => String(value || "").toUpperCase()
      }
    >
      {type === "date" ? (
        <AppDatePicker />
      ) : (
        <AppFieldInput name={name} type={type} {...props} />
      )}
    </Form.Item>
  );
  async function addAttachments(fileList) {
    if (!attachmentsReady || busy) return;
    setError("");
    const available = 8 - attachments.length;
    const selected = [...fileList].slice(0, available);
    if (selected.length < fileList.length) setError("Maximum 8 Attachments Per Case.");
    attachmentTasks.current += 1;
    setAttachmentsPreparing(attachmentTasks.current);
    try {
      const added = await Promise.all(selected.map(fileAsAdminAttachment));
      const valid = added.filter((file) => file.size <= 5 * 1024 * 1024);
      if (valid.length !== added.length) setError("Attachments Over 5 MB Were Skipped.");
      setAttachments((current) => {
        const next = [...current, ...valid].slice(0, 8);
        const total = next.reduce((sum, file) => sum + (file.size || Math.ceil(file.base64.length * 0.75)), 0);
        if (total > 20 * 1024 * 1024) {
          setError("Maximum Total Attachment Size Is 20 MB Per Case.");
          return current;
        }
        return next;
      });
    } catch (err) {
      setError(err.message);
    } finally {
      attachmentTasks.current -= 1;
      setAttachmentsPreparing(attachmentTasks.current);
    }
  }
  const attachmentFileList = attachments.map((file) => ({
    uid: file.id,
    name: file.name,
    status: "done",
    size: file.size || Math.ceil(file.base64.length * 0.75),
    type: file.type,
    url: `data:${file.type};base64,${file.base64}`,
  }));
  return (
    <Modal
      className="workflow-modal admin-process-modal"
      open
      footer={null}
      closable={false}
      width={820}
      onCancel={() => !busy && onClose()}
      mask={{ closable: !busy }}
      destroyOnHidden
    >
      <Form
        className="data-dialog admin-dialog"
        form={formApi}
        initialValues={initialValues}
        layout="vertical"
        disabled={readOnly}
        autoComplete="off"
        noValidate
        onKeyDown={advanceFieldOnEnter}
      >
        <AppButton
          type="button"
          className="sticky-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </AppButton>
        <div className="panel-heading">
          <span className="eyebrow">{readOnly ? "Admin Process Preview" : "Admin Process"}</span>
          <h2>
            <span>{claim.serial}</span>
            <i aria-hidden="true" />
            <span>{shown(claim.model)}</span>
          </h2>
          <p>
            {shown(claim.dealerName || claim.customer)} | {shown(claim.area)} |{" "}
            {shown(claim.salesperson)}
          </p>
        </div>
        <fieldset className="admin-section">
          <legend>Result Review</legend>
          <div className="review-row">
            <Form.Item
              label="Result"
              name="result"
            >
              <Select
                className="form-select"
                autoComplete="new-password"
                options={adminResults.map((value) => ({ value, label: value }))}
                placeholder="Select Result"
                allowClear
              />
            </Form.Item>
            <span className="approval-state">
              Approval: <strong>{approvalStatus}</strong>
            </span>
            {!readOnly && claim.status !== "complete" && (
              <AppButton
                type="button"
                className="primary"
                disabled={busy || !attachmentsReady || attachmentsPreparing > 0}
                onClick={() => save("submit")}
              >
                Send For Approval
              </AppButton>
            )}
          </div>
        </fieldset>
        <fieldset className="admin-section">
          <legend>Settlement</legend>
          <WarrantyLookup claim={claim} />
          {!readOnly && (
            <div className="settlement-lookup-action">
              <AppButton
                type="button"
                className="secondary"
                loading={wanLookupLoading}
                disabled={busy}
                onClick={findWanDetails}
              >
                <SearchIcon size={16} />
                {wanLookupLoading ? "Searching..." : "Lookup WAN Details"}
              </AppButton>
            </div>
          )}
          <div className="admin-fields">
            {input("WAN No.", "wanNo")}
            {input("Replace Item", "replaceItem", {
              disabled: replacementItemExcluded,
              placeholder: replacementItemExcluded ? "Not Applicable" : undefined,
            })}
            {input("Replace Serial No.", "replaceSerialNo")}
            {input("Settle Date", "settleDate", { type: "date" })}
            <Form.Item
              className="wide"
              label="Pending With Reason"
              name="pendingReason"
              normalize={(value) => String(value || "").toUpperCase()}
            >
              <TextArea rows={3} />
            </Form.Item>
          </div>
        </fieldset>
        <fieldset className="admin-section">
          <legend>Battery Stock</legend>
          {stockLoading ? <Spin size="small" /> : stockError ? <Alert type="error" showIcon title={stockError} /> : linkedStock && linkedStock.state !== "cancelled" ? (
            <><Checkbox checked disabled>Keep Battery For Stock</Checkbox><span className="stock-linked-type">{stockTypeLabel(linkedStock)}</span></>
          ) : (
            <>
              <Form.Item name="keepForStock" getValueProps={(value) => ({ checked: value === "yes" })} getValueFromEvent={(event) => event.target.checked ? "yes" : ""}>
                <Checkbox>Keep Battery For Stock</Checkbox>
              </Form.Item>
              {keepForStock && (
                <div className="admin-fields">
                  <Form.Item label="Stock Type" name="stockType">
                    <Select placeholder="Select Stock Type" options={stockTypeOptions} />
                  </Form.Item>
                  <Form.Item label="Stock-In Date" name="stockReceivedDate">
                    <AppDatePicker placeholder="Today if left blank" />
                  </Form.Item>
                </div>
              )}
            </>
          )}
        </fieldset>
        <Collapse
          className="additional-details"
          items={[
            {
              key: "additional",
              label: "Additional Claim Details",
              extra: <small>Optional</small>,
              children: (
                <div className="admin-fields">
                  {input("Claim Date", "claimDate", { type: "date" })}
                  {input("Battery Installed Date", "batteryInstalledDate", {
                    type: "date",
                  })}
                  {input("Car Model / Variant", "carModel")}
                  {input("Vehicle Reg. Number", "vehicleRegistrationNo")}
                  {input("Vehicle Reg. Date", "vehicleRegistrationDate", {
                    type: "date",
                  })}
                  <div className="mileage-fields">
                    {input("Prev Installed Mileage", "mileage1", {
                      type: "number",
                      min: 0,
                    })}
                    {input("Current Mileage", "mileage2", {
                      type: "number",
                      min: 0,
                    })}
                    <Form.Item
                      noStyle
                      shouldUpdate={(previous, current) =>
                        previous.mileage1 !== current.mileage1 ||
                        previous.mileage2 !== current.mileage2
                      }
                    >
                      {({ getFieldValue }) => {
                        const previousMileage = getFieldValue("mileage1");
                        const currentMileage = getFieldValue("mileage2");
                        const hasBoth =
                          previousMileage !== "" &&
                          previousMileage !== undefined &&
                          currentMileage !== "" &&
                          currentMileage !== undefined;
                        return (
                          <div className="used-mileage-summary">
                            <span>Used Mileage:</span>
                            <strong>
                              {hasBoth
                                ? `${Number(currentMileage) - Number(previousMileage)} KM`
                                : "-"}
                            </strong>
                          </div>
                        );
                      }}
                    </Form.Item>
                  </div>
                  {input("Direct Replaced S/N", "directReplacedSerialNo")}
                  <Form.Item
                    className="wide"
                    label="Remarks"
                    name="remarks1"
                  >
                    <TextArea className="remarks-textarea" rows={3} maxLength={remarksMaxLength} showCount autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                  </Form.Item>
                  <fieldset className="admin-section attachment-links-section wide">
                    <legend>Attachment Links</legend>
                    <Form.Item name="attachmentLinks" extra="Paste attachment URLs or labelled links from the notification email, one per line.">
                      <TextArea className="remarks-textarea attachment-links-textarea" aria-label="Attachment Links" rows={3} wrap="off" maxLength={attachmentLinksMaxLength} showCount autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Photo Of Current Mileage: https://..." />
                    </Form.Item>
                    {!readOnly && <AttachmentLinkEditor formApi={formApi} disabled={busy} />}
                    {attachmentLinkRows(attachmentLinks).length > 0 && (
                      <div className="attachment-links-preview" aria-label="Attachment Links Preview">
                        <strong>Link Preview</strong>
                        <RemarksContent value={attachmentLinks} separateLinks />
                      </div>
                    )}
                  </fieldset>
                </div>
              ),
            },
          ]}
        />
        <section className="upload-section admin-attachments">
          <div className="upload-heading attachment-heading">
            <div>
              <strong><Paperclip size={16} /> Supporting Documents</strong>
              <span>Up To 8 Files, 5 MB Each, 20 MB Total</span>
            </div>
            <span>{attachments.length} / 8</span>
          </div>
          <AntUpload
            accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
            multiple
            disabled={readOnly}
            className="claim-photo-upload"
            listType="picture-card"
            fileList={attachmentFileList}
            onPreview={(file) => {
              const url = file.url || file.thumbUrl || "";
              if (file.type?.startsWith("image/")) {
                setPreviewImage(url);
                return;
              }
              window.open(url, "_blank", "noopener,noreferrer");
            }}
            beforeUpload={(file, files) => {
              if (file.uid === files[0]?.uid) addAttachments(files);
              return AntUpload.LIST_IGNORE;
            }}
            onRemove={readOnly ? undefined : (file) => {
              setAttachments((current) => current.filter((item) => item.id !== file.uid));
              return false;
            }}
          >
            {!readOnly && attachments.length < 8 && (
              <AppButton type="button" className="ant-upload-trigger" disabled={!attachmentsReady || attachmentsPreparing > 0 || busy}>
                <Plus size={18} />
                <span>Upload</span>
              </AppButton>
            )}
          </AntUpload>
        </section>
        {attachmentLoadError && (
          <Alert className="app-alert" type="error" showIcon
            title="Supporting Documents Could Not Be Loaded. Saving Is Paused To Protect Existing Files."
            description={attachmentLoadError}
            action={<AppButton onClick={() => setAttachmentReload((value) => value + 1)} disabled={attachmentLoading}>Retry</AppButton>}
          />
        )}
        {attachmentsPreparing > 0 && <div role="status">Preparing Supporting Documents...</div>}
        {error && (
          <Alert className="app-alert" type="error" showIcon message={error} />
        )}
        <div className="dialog-actions">
          <AppButton className="secondary" onClick={onClose}>
            {readOnly ? "Close" : "Cancel"}
          </AppButton>
          {!readOnly && (
            <AppButton
              className="primary"
              loading={busy}
              disabled={!attachmentsReady || attachmentsPreparing > 0}
              onClick={() =>
                save(
                  claim.status === "complete"
                    ? "save-details"
                    : "save-details",
                )
              }
            >
              Save Details
            </AppButton>
          )}
          {!readOnly && nextClaim && (
            <AppButton className="secondary" loading={busy} disabled={!attachmentsReady || attachmentsPreparing > 0} title={`Save and open ${nextClaim.serial}`} onClick={() => save("save-details", true)}>
              Save &amp; Next
            </AppButton>
          )}
          {!readOnly && settlement && claim.status !== "complete" && (
            <AppButton
              className="primary"
              loading={busy}
              disabled={!attachmentsReady || attachmentsPreparing > 0}
              onClick={() => save("complete")}
            >
              Complete Claim
            </AppButton>
          )}
        </div>
      </Form>
      <Modal
        title={`Select WAN Record For ${claim.serial}`}
        open={wanMatches.length > 1}
        footer={null}
        onCancel={() => setWanMatches([])}
        destroyOnHidden
      >
        <div className="wan-match-list">
          {wanMatches.map((record, index) => (
            <button
              type="button"
              key={`${record.wanNo || "wan"}-${record.replaceSerialNo || index}`}
              onClick={() => applyWanDetails(record)}
            >
              <strong>{shown(record.wanNo)}</strong>
              <span>{shown(record.settleDate)}</span>
              <small>Replace S/N: {record.replaceSerialNo || "-"}</small>
              <span className="wan-replace-item">{shown(record.replaceItem)}</span>
              <small className="wan-warranty-status">{shown(record.warrantyStatus)}</small>
            </button>
          ))}
        </div>
      </Modal>
      {previewImage && (
        <Image
          styles={{ root: { display: "none" } }}
          preview={{
            open: true,
            onOpenChange: (open) => !open && setPreviewImage(""),
          }}
          src={previewImage}
        />
      )}
    </Modal>
  );
}

const warehouseFieldNames = [
  "receivedDate",
  "firstTestDate",
  "secondTestDate",
  "batchCode",
  "productDate",
  "judgment",
  "preOcv",
  "preCca",
  "preResult",
  "postOcv",
  "postCca",
  "postResult",
  "loadTestVoltage",
  "loadTestResult",
  "hydrometer",
  "result",
  "factory",
];
const warehouseRequiredFields = [
  ["receivedDate", "Date Received"],
  ["firstTestDate", "First Test Date"],
  ["secondTestDate", "Second Test Date"],
];
const isBlank = (value) => value === undefined || value === null || String(value).trim() === "";
const missingRequiredFields = (data, fields) =>
  fields.filter(([name]) => isBlank(data[name]));
const fileAsPhoto = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        id: crypto.randomUUID(),
        name: file.name,
        type: file.type,
        base64: String(reader.result).split(",")[1],
      });
    reader.onerror = () => reject(new Error(`Could Not Read ${file.name}`));
    reader.readAsDataURL(file);
  });
const imageElementFromFile = (file) => {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve({ image, release: () => URL.revokeObjectURL(url) });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read this photo. Retake it or choose the original image."));
    };
    image.src = url;
  });
};
const compressImageFile = async (file, maxSide = 1600, quality = 0.82, preserveOriginal = false) => {
  if (!file.type.startsWith("image/"))
    return file;
  const tooSmall = () => new Error("This photo is too small to use. Choose the original image or retake the photo.");
  if (file.size < 2048) throw tooSmall();
  if (preserveOriginal && file.size <= 10 * 1024 * 1024 && /^image\/(?:jpeg|png|webp)$/i.test(file.type)) {
    const { image, release } = await imageElementFromFile(file);
    try {
      if (image.naturalWidth < 16 || image.naturalHeight < 16) throw tooSmall();
      return file;
    } finally {
      release();
    }
  }
  let source;
  let release = () => {};
  if (typeof createImageBitmap === "function") {
    try {
      source = await createImageBitmap(file);
      release = () => source.close();
    } catch {
      // Some Android camera providers cannot be decoded through ImageBitmap.
    }
  }
  if (!source || source.width < 16 || source.height < 16) {
    release();
    const decoded = await imageElementFromFile(file);
    source = decoded.image;
    release = decoded.release;
  }
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  if (width < 16 || height < 16) {
    release();
    throw tooSmall();
  }
  let blob;
  try {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
  } finally {
    release();
  }
  if (blob && blob.size < 2048) throw tooSmall();
  return blob
    ? new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
        type: "image/jpeg",
      })
    : file;
};
const fileAsAdminAttachment = async (file) => {
  if (!/\.(pdf|jpe?g|png|webp|docx|xlsx)$/i.test(file.name))
    throw new Error("Use PDF, JPG, PNG, WebP, DOCX Or XLSX Files.");
  const uploadFile = await compressImageFile(file);
  const encoded = await fileAsPhoto(uploadFile);
  return { ...encoded, size: uploadFile.size };
};
export function WarehouseData({ claim, onClose, onSaved }) {
  const maxPhotosFor = (kind) => kind === "test" ? 5 : 3;
  const initialValues = Object.fromEntries(
    warehouseFieldNames.map((name) => [name, claim.warehouse?.[name] || ""]),
  );
  // Older records stored one shared result; retain it as the final-test result.
  initialValues.postResult ||= claim.warehouse?.result || "";
  const [formApi] = Form.useForm();
  const [photos, setPhotos] = useState({ battery: [], test: [] });
  const [photosReady, setPhotosReady] = useState(false);
  const [photoLoadError, setPhotoLoadError] = useState("");
  const [photoReload, setPhotoReload] = useState(0);
  const [photosPreparing, setPhotosPreparing] = useState(0);
  const photoTasks = useRef(0);
  const [previewImage, setPreviewImage] = useState("");
  const [ocrReview, setOcrReview] = useState(null);
  const [ocrTest, setOcrTest] = useState("first");
  const [ocrBusy, setOcrBusy] = useState(false);
  const ocrInput = useRef(null);
  const photoPickerInputs = useRef({});
  const headingRef = useRef(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const photoSaveBlocked = busy || !photosReady || photosPreparing > 0 || ocrBusy;
  useLayoutEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, []);
  useEffect(() => {
    let active = true;
    setPhotosReady(false);
    setPhotoLoadError("");
    api(`/api/claims/${claim.id}/photos`)
      .then((files) => {
        if (active) {
          setPhotos({ battery: files.battery || [], test: files.test || [] });
          setPhotosReady(true);
        }
      })
      .catch((err) => active && setPhotoLoadError(err.message))
      .finally(() => active && setBusy(false));
    return () => {
      active = false;
    };
  }, [claim.id, photoReload]);
  async function addPhotos(kind, fileList) {
    if (!photosReady || busy) return;
    setError("");
    const limit = maxPhotosFor(kind);
    const files = [...fileList].filter((file) =>
      file.type.startsWith("image/"),
    );
    if (!files.length) {
      setError("Choose an image file.");
      return;
    }
    if (photos[kind].length + files.length > limit) {
      setError(`Add up to ${limit} ${kind === "test" ? "test result" : "battery"} photos.`);
      return;
    }
    photoTasks.current += 1;
    setPhotosPreparing(photoTasks.current);
    try {
      const compressed = await Promise.all(files.map((file) => compressImageFile(file, 1600, 0.82, isAndroid)));
      const valid = compressed.filter(
        (file) => file.size <= 10 * 1024 * 1024,
      );
      if (valid.length !== compressed.length)
        setError("Photos Over 10 MB After Compression Were Skipped.");
      const added = await Promise.all(valid.map(fileAsPhoto));
      setPhotos((current) => ({
        ...current,
        [kind]: [...current[kind], ...added].slice(0, limit),
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      photoTasks.current -= 1;
      setPhotosPreparing(photoTasks.current);
    }
  }
  function removePhoto(kind, id) {
    Modal.confirm({
      title: "Delete Photo?",
      content: "This Photo Will Be Removed When You Save The Warehouse Data.",
      okText: "Delete Photo",
      cancelText: "Keep Photo",
      okButtonProps: { danger: true },
      onOk: () =>
        setPhotos((current) => ({
          ...current,
          [kind]: current[kind].filter((photo) => photo.id !== id),
        })),
    });
    return false;
  }
  async function scanTestSheet(file) {
    if (!file) return;
    if (!photosReady || busy || photoTasks.current > 0) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image of the test sheet.");
      return;
    }
    setOcrBusy(true);
    setError("");
    try {
      const [compressed, ocrImage] = await Promise.all([
        compressImageFile(file, 1600, 0.82, isAndroid),
        compressImageFile(file, 2400, 0.95),
      ]);
      const [photo, scanPhoto] = await Promise.all([
        fileAsPhoto(compressed),
        fileAsPhoto(ocrImage),
      ]);
      const detected = await api("/api/ocr/test-sheet", {
        method: "POST",
        body: JSON.stringify({ image: scanPhoto }),
      });
      setOcrReview({
        photo,
        testDate: dayjs().format("YYYY-MM-DD"),
        voltage: detected.voltage || "",
        measuredCca: detected.measuredCca || "",
        result: detected.result || "",
        format: detected.format || "Unknown",
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setOcrBusy(false);
      if (ocrInput.current) ocrInput.current.value = "";
    }
  }
  function applyOcrResult() {
    if (!ocrReview) return;
    if (photos.test.length >= maxPhotosFor("test")) {
      setError(`Test Result Photos are limited to ${maxPhotosFor("test")}. Remove one before applying the scan.`);
      return;
    }
    formApi.setFieldsValue(
      ocrTest === "first"
        ? {
            firstTestDate: ocrReview.testDate,
            preOcv: ocrReview.voltage,
            preCca: ocrReview.measuredCca,
            preResult: ocrReview.result,
          }
        : {
            secondTestDate: ocrReview.testDate,
            postOcv: ocrReview.voltage,
            postCca: ocrReview.measuredCca,
            postResult: ocrReview.result,
          },
    );
    setPhotos((current) => ({
      ...current,
      test: [...current.test, ocrReview.photo].slice(0, maxPhotosFor("test")),
    }));
    setOcrReview(null);
    message.success("Test Sheet Applied");
  }
  async function submit() {
    if (!photosReady) {
      setError("Reload Photos Before Saving. Your Existing Photos Have Not Been Changed.");
      return;
    }
    if (photoTasks.current > 0 || ocrBusy) {
      setError("Wait For Photos To Finish Processing.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    const data = formApi.getFieldsValue(true);
    try {
      const result = await api(`/api/claims/${claim.id}/warehouse`, {
        method: "PUT",
        body: JSON.stringify({
          version: claim.version,
          data,
          files: photos,
        }),
      });
      message.success("Warehouse Data Saved");
      onSaved(result.claim);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const input = (label, name, { type, ...props } = {}) => (
    <Form.Item
      label={label}
      name={name}
      normalize={
        type === "date" || type === "number"
          ? undefined
          : (value) => String(value || "").toUpperCase()
      }
    >
      {type === "date" ? (
        <AppDatePicker />
      ) : (
        <AppFieldInput name={name} type={type} {...props} />
      )}
    </Form.Item>
  );
  const photoGroup = (title, kind) => {
    const limit = maxPhotosFor(kind);
    const fileList = photos[kind].map((photo) => ({
      uid: photo.id,
      name: photo.name,
      status: "done",
      size: photo.size || Math.ceil(photo.base64.length * 0.75),
      type: photo.type,
      url: `data:${photo.type};base64,${photo.base64}`,
    }));
    return (
      <section className="upload-section">
        <div className="upload-heading attachment-heading">
          <div>
            <strong>{title}</strong>
            <span>Up To {limit} Photos, 10 MB Each</span>
          </div>
          <span>{fileList.length > limit ? `${fileList.length} existing` : `${fileList.length} / ${limit}`}</span>
        </div>
        <div className="warehouse-upload-controls"><AntUpload
          className="claim-photo-upload"
          accept="image/*"
          multiple
          listType="picture-card"
          fileList={fileList}
          beforeUpload={(file, files) => {
            if (file.uid === files[0]?.uid) addPhotos(kind, files);
            return AntUpload.LIST_IGNORE;
          }}
          onPreview={(file) => {
            const url = file.url || file.thumbUrl || "";
            if (file.type?.startsWith("image/")) setPreviewImage(url);
          }}
          onRemove={(file) => {
            removePhoto(kind, file.uid);
            return false;
          }}
        >{!isAndroid && fileList.length < limit ? <AppButton className="ant-upload-trigger" type="button" disabled={photoSaveBlocked}><Plus size={18} /><span>Upload</span></AppButton> : null}</AntUpload>
        {isAndroid && fileList.length < limit && <>
          <input
            ref={(input) => { photoPickerInputs.current[kind] = input; }}
            className="photo-native-input"
            type="file"
            aria-label={`Upload ${title}`}
            onChange={(event) => {
              if (event.target.files?.length) addPhotos(kind, event.target.files);
              event.target.value = "";
            }}
          />
          <AppButton className="warehouse-upload-trigger" type="button" disabled={photoSaveBlocked} aria-label={`Upload ${title}`} onClick={() => photoPickerInputs.current[kind]?.click()}><Plus size={18} /><span>Upload</span></AppButton>
        </>}
        </div>
      </section>
    );
  };
  return (
    <>
      <Modal
        className="workflow-modal warehouse-data-modal"
        open
        footer={null}
        closable={false}
        width={820}
        onCancel={() => !busy && onClose()}
        mask={{ closable: !busy }}
        destroyOnHidden
        afterOpenChange={(isOpen) => {
          if (isOpen && window.matchMedia("(max-width: 767px)").matches) {
            headingRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <Form
          className="data-dialog warehouse-dialog"
          form={formApi}
          initialValues={initialValues}
          layout="vertical"
          noValidate
          onFinish={submit}
          onKeyDown={advanceFieldOnEnter}
        >
          <div className="warehouse-top-actions">
            <AppButton
              type="button"
              className="warehouse-top-save"
              onClick={() => formApi.submit()}
              disabled={photoSaveBlocked}
              loading={busy}
              title="Save Warehouse Data"
              aria-label="Save Warehouse Data"
            >
              {!busy && <Save size={20} />}
            </AppButton>
            <AppButton
              type="button"
              className="sticky-close"
              onClick={onClose}
              disabled={busy}
              aria-label="Close"
            >
              <X size={20} />
            </AppButton>
          </div>
          <div className="panel-heading" ref={headingRef} tabIndex={-1}>
            <span className="eyebrow">Warehouse Data</span>
            <h2>
              <span>{claim.serial}</span>
              <i aria-hidden="true" />
              <span>{shown(claim.model)}</span>
            </h2>
            <p>
              {shown(claim.dealerName || claim.customer)} | {shown(claim.area)}{" "}
              | {shown(claim.salesperson)}
            </p>
          </div>
          <div className="warehouse-fields">
            <div className="warehouse-row warehouse-primary-row">
              {input("Date Received", "receivedDate", { type: "date" })}
              {input("Battery Batch / Code", "batchCode")}
              {input("Production Date", "productDate")}
            </div>
            <div className="warehouse-row warehouse-secondary-row">
              {input("Factory", "factory")}
              {input("Judgement Result", "judgment")}
              {input("Hydrometer", "hydrometer")}
            </div>
            <section className="ocr-scan-section">
              <div className="ocr-scan-copy">
                <strong>Test Sheet OCR</strong>
                <span>Extract voltage, measured CCA and result</span>
              </div>
              <div className="ocr-scan-actions">
                <Select
                  value={ocrTest}
                  onChange={setOcrTest}
                  options={[
                    { value: "first", label: "First Test" },
                    { value: "second", label: "Second Test" },
                  ]}
                  disabled={photoSaveBlocked}
                  aria-label="Select test stage"
                />
                <AppButton type="button" className="secondary" onClick={() => ocrInput.current?.click()} loading={ocrBusy} disabled={photoSaveBlocked || photos.test.length >= maxPhotosFor("test")}>
                  {!ocrBusy && <Camera size={17} />}
                  Scan Test Sheet
                </AppButton>
              </div>
              <input
                ref={ocrInput}
                className="ocr-file-input"
                hidden
                type="file"
                accept={isAndroid ? undefined : "image/*"}
                onChange={(event) => scanTestSheet(event.target.files?.[0])}
              />
            </section>
            <fieldset className="test-box">
              <legend>Pre-Charge Data</legend>
              {input("First Test Date", "firstTestDate", { type: "date" })}
              {input("OCV (V)", "preOcv", {
                type: "number",
                min: 0,
                step: "0.01",
              })}
              {input("CCA (A)", "preCca", { type: "number", min: 0, step: 1 })}
              {input("Result", "preResult")}
            </fieldset>
            <fieldset className="test-box">
              <legend>After-Charge Data (12 Hours)</legend>
              {input("Second Test Date", "secondTestDate", { type: "date" })}
              {input("OCV (V)", "postOcv", {
                type: "number",
                min: 0,
                step: "0.01",
              })}
              {input("CCA (A)", "postCca", { type: "number", min: 0, step: 1 })}
              {input("Result", "postResult")}
            </fieldset>
            <fieldset className="test-box load-test-box">
              <legend>Load Test Data</legend>
              {input("Load Test (V)", "loadTestVoltage", {
                type: "number",
                min: 0,
                step: "0.01",
              })}
              {input("Result", "loadTestResult")}
            </fieldset>
            <div className="warehouse-photo-groups">
              {photoGroup("Battery Photos", "battery")}
              {photoGroup("Test Result Photos", "test")}
            </div>
          </div>
          {photoLoadError && (
            <Alert className="app-alert" type="error" showIcon
              title="Photos Could Not Be Loaded. Saving Is Paused To Protect Existing Photos."
              description={photoLoadError}
              action={<AppButton onClick={() => setPhotoReload((value) => value + 1)}>Retry</AppButton>}
            />
          )}
          {photosPreparing > 0 && <div role="status">Preparing Photos...</div>}
          {error && (
            <Alert
              className="app-alert"
              type="error"
              showIcon
              title={error}
            />
          )}
          <div className="dialog-actions">
            <AppButton className="secondary" onClick={onClose}>
              Cancel
            </AppButton>
            <AppButton className="primary" htmlType="submit" loading={busy} disabled={photoSaveBlocked}>
              {busy ? "Loading..." : "Save Warehouse Data"}
            </AppButton>
          </div>
        </Form>
      </Modal>
      {previewImage && (
        <Image
          styles={{ root: { display: "none" } }}
          preview={{
            open: true,
            onOpenChange: (open) => !open && setPreviewImage(""),
          }}
          src={previewImage}
        />
      )}
      <Modal
        title={`Review ${ocrTest === "first" ? "First" : "Second"} Test Scan`}
        open={Boolean(ocrReview)}
        onCancel={() => setOcrReview(null)}
        onOk={applyOcrResult}
        okText="Apply Result"
        okButtonProps={{ disabled: !ocrReview?.testDate }}
        destroyOnHidden
      >
        {ocrReview && (
          <div className="ocr-review-fields">
            <span className="ocr-format">Detected format: {ocrReview.format}</span>
            <div className="ocr-review-preview">
              <Image
                src={`data:${ocrReview.photo.type};base64,${ocrReview.photo.base64}`}
                alt="Scanned test sheet"
                preview={{ mask: "Open Full Image" }}
              />
            </div>
            <label>
              Test Date *
              <AppFieldInput
                type="date"
                value={ocrReview.testDate}
                onChange={(event) => setOcrReview((current) => ({ ...current, testDate: event.target.value }))}
              />
            </label>
            <label>
              Voltage (V)
              <AppFieldInput
                type="number"
                step="0.01"
                value={ocrReview.voltage}
                onChange={(event) => setOcrReview((current) => ({ ...current, voltage: event.target.value }))}
              />
            </label>
            <label>
              Measured CCA
              <AppFieldInput
                type="number"
                step="1"
                value={ocrReview.measuredCca}
                onChange={(event) => setOcrReview((current) => ({ ...current, measuredCca: event.target.value }))}
              />
            </label>
            <label>
              Result
              <AppFieldInput
                value={ocrReview.result}
                onChange={(event) => setOcrReview((current) => ({ ...current, result: event.target.value.toUpperCase() }))}
              />
            </label>
          </div>
        )}
      </Modal>
    </>
  );
}

export function ApprovalForm({ claim, onClose, onSaved, canApprove = true }) {
  const existing = claim.approval || {};
  const initialValues = {
    decision: ["approved", "review_requested"].includes(existing.decision)
      ? existing.decision
      : "",
    comments: ["approved", "review_requested"].includes(existing.decision)
      ? existing.comments || ""
      : "",
  };
  const [formApi] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewOnly = claim.status !== "sales" || !canApprove;
  async function submit(values) {
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/claims/${claim.id}/approval`, {
        method: "PUT",
        body: JSON.stringify({
          version: claim.version,
          data: values,
        }),
      });
      message.success(
        values.decision === "approved" ? "Result Approved" : "Admin Review Requested",
      );
      onSaved(result.claim);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      className="workflow-modal sales-approval-modal"
      open
      footer={null}
      closable={false}
      width={820}
      onCancel={() => !busy && onClose()}
      mask={{ closable: !busy }}
      destroyOnHidden
    >
      <Form
        className="data-dialog approval-dialog"
        form={formApi}
        initialValues={initialValues}
        layout="vertical"
        noValidate
        onFinish={submit}
        onKeyDown={advanceFieldOnEnter}
      >
        <AppButton
          type="button"
          className="sticky-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </AppButton>
        <div className="panel-heading">
          <span className="eyebrow">Salesperson Approval</span>
          <h2>
            <span>{claim.serial}</span>
            <i aria-hidden="true" />
            <span>{shown(claim.model)}</span>
          </h2>
          <p>
            {shown(claim.dealerName || claim.customer)} | {shown(claim.area)} |{" "}
            {shown(claim.salesperson)}
          </p>
        </div>
        <div className="approval-result">
          <span>Result</span>
          <strong>{shown(claim.admin?.result)}</strong>
        </div>
        <div className="approval-fields">
          <Form.Item
            label="Decision"
            name="decision"
            required={!viewOnly}
            rules={
              viewOnly
                ? []
                : [{ required: true, message: "Select A Decision." }]
            }
          >
            <Select
              className="form-select"
              disabled={viewOnly}
              placeholder="Select Decision"
              options={[
                { value: "approved", label: "Approve Final Result" },
                { value: "review_requested", label: "Request Admin Review" },
              ]}
            />
          </Form.Item>
          <Form.Item
            label="Comments"
            name="comments"
            normalize={(value) => String(value || "").toUpperCase()}
          >
            <TextArea rows={4} readOnly={viewOnly} />
          </Form.Item>
        </div>
        {error && (
          <Alert className="app-alert" type="error" showIcon message={error} />
        )}
        <div className="dialog-actions">
          <AppButton type="button" className="secondary" onClick={onClose}>
            {viewOnly ? "Close" : "Cancel"}
          </AppButton>
          {!viewOnly && (
            <AppButton
              className="primary"
              htmlType="submit"
              disabled={busy}
              loading={busy}
            >
              {busy ? "Saving..." : "Submit Decision"}
            </AppButton>
          )}
        </div>
      </Form>
    </Modal>
  );
}
