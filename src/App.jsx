import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Checkbox,
  DatePicker,
  Empty,
  Form,
  Image,
  Input,
  message,
  Modal,
  notification,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Spin,
  Statistic,
  Tabs,
  Timeline,
  Tooltip,
  Typography,
} from "antd";
import {
  BarChart3,
  ArrowUp,
  Ban,
  BatteryCharging,
  ChevronDown,
  Check,
  FileText,
  History,
  Images,
  List,
  LogOut,
  PackageOpen,
  Package,
  Plus,
  Printer,
  Search as SearchIcon,
  ScanLine,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import dayjs from "dayjs";
import { api, setAuthToken } from "./api";
import { AppButton, AppPagination, SearchInput } from "./components/AppControls";
import StatusTabs from "./components/StatusTabs";
import { AdminProcess, ApprovalForm, ClaimForm, WarehouseData } from "./features/WorkflowForms";
import MobileCodeScanner from "./components/MobileCodeScanner";
import NotifySalesperson from "./features/NotifySalesperson";
import BulkApprovalDialog from "./features/BulkApprovalDialog";
import SalesPhotoPreview from "./features/SalesPhotoPreview";
import ClaimsOverview, { matchesOverview } from "./features/ClaimsOverview";
import { RemarksContent } from "./components/RemarkLinks";
import { attachmentLinkRows } from "./utils/remarkLinks";
import { additionalMetrics, formatDisplayDate, shown, stageLabel, titleCase } from "./utils/claimFormatting";
import { groupClaimsByCompanyBranch, groupKeyForClaim, sortClaims, claimSortOptions, groupSortOptions } from "./utils/claimGrouping";
import "./features/ClaimGrouping.css";

import AutoCountCopy from "./features/AutoCountCopy";
import WarrantyLookup from "./features/WarrantyLookup";

const ManagementDashboard = lazy(() => import("./features/ManagementDashboard"));
const ReportPanel = lazy(() => import("./features/ReportPanel"));
const BatteryStock = lazy(() => import("./features/BatteryStock"));
const brandLogo = `${import.meta.env.BASE_URL}kai-shen-logo.svg`;

const pages = [
  { id: "claims", label: "Claims Operations", icon: List },
  { id: "stock", label: "Battery Stock", icon: Package },
  { id: "sales", label: "Sales Approvals", icon: ShieldCheck },
  { id: "dashboard", label: "Management Dashboard", icon: BarChart3 },
];

const pagesForRole = (role) => {
  if (role === "manager") return pages.filter((item) => item.id === "dashboard");
  if (role === "sales") return pages.filter((item) => ["sales", "dashboard"].includes(item.id));
  if (role === "warehouse_preview") return pages.filter((item) => ["claims", "stock"].includes(item.id));
  return ["master", "owner", "admin"].includes(role) ? pages : pages.filter((item) => item.id !== "stock");
};
const roleLabel = (role) => role === "warehouse_preview" ? "Warehouse Preview" : role;

function SignIn({ onSuccess, startupError }) {
  const [formApi] = Form.useForm();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(values) {
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setAuthToken(result.token);
      onSuccess(result.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="signin-page">
      <Form
        className="signin-panel"
        form={formApi}
        layout="vertical"
        onFinish={submit}
      >
        <div className="signin-brand">
          <img className="brand-logo" src={brandLogo} alt="Kai Shen" />
          <div>
            <strong>Battery Claim App</strong>
          </div>
        </div>
        <h1>Sign In</h1>
        <Form.Item
          label="Username"
          name="username"
          rules={[{ required: true, message: "Enter Username." }]}
        >
          <Input name="username" autoComplete="username" required autoFocus />
        </Form.Item>
        <Form.Item
          label="Password"
          name="password"
          rules={[{ required: true, message: "Enter Password." }]}
        >
          <Input.Password
            name="password"
            autoComplete="current-password"
            required
          />
        </Form.Item>
        {error && (
          <Alert className="app-alert" type="error" showIcon message={error} />
        )}
        {!error && startupError && (
          <Alert className="app-alert" type="warning" showIcon message={startupError} />
        )}
        <AppButton className="primary" htmlType="submit" loading={busy}>
          {busy ? "Signing In..." : "Sign In"}
        </AppButton>
      </Form>
    </main>
  );
}

function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 280);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;
  return (
    <AppButton
      className="back-to-top"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Back to top"
      title="Back to top"
    >
      <ArrowUp size={18} />
    </AppButton>
  );
}

const claimViews = [
  { id: "all", label: "All Cases", statuses: null },
  { id: "reported", label: "Collection", statuses: ["reported"] },
  {
    id: "arrived",
    label: "Warehouse Inspecting",
    statuses: ["arrived", "tested"],
  },
  { id: "admin", label: "Claim Processing", statuses: ["admin", "settlement"] },
  { id: "sales", label: "Sales Approval", statuses: ["sales"] },
  { id: "complete", label: "Completed", statuses: ["complete"] },
  { id: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
];
function daysSinceReport(value) {
  if (!value) return null;
  const start = new Date(`${value}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (!Number.isFinite(start.getTime()) || start >= today) return 0;
  return Math.floor((today.getTime() - start.getTime()) / 86400000);
}
function stageDetail(claim, view) {
  if (view === "reported") {
    const days = daysSinceReport(claim.claimDate);
    return days === null
      ? "Report Date Not Recorded"
      : (
          <span
            className={
              days > 21
                ? "report-age report-age-critical"
                : days > 14
                  ? "report-age report-age-warning"
                  : "report-age"
            }
          >
            {days} Day{days === 1 ? "" : "s"} Since Report
          </span>
        );
  }
  if (view === "arrived") {
    const data = claim.warehouse || {};
    return [
      ["Arrived", data.receivedDate],
      ["First Test Date", data.firstTestDate],
      ["Second Test Date", data.secondTestDate],
    ].map(([label, date]) => (
      <span key={label} className={date ? "stage-date-complete" : undefined}>
        {label} - {date ? formatDisplayDate(date) : "Pending"}
      </span>
    ));
  }
  if (claim.status === "complete")
    return claim.admin?.result
      ? String(claim.admin.result)
          .toLowerCase()
          .replace(/\b\w/g, (letter) => letter.toUpperCase())
      : "Result Not Recorded";
  if (claim.status === "cancelled")
    return claim.cancellation?.reason || "Claim Cancelled";
  return (
    {
      reported: "Arrange Battery Collection",
      arrived: "Warehouse Inspection In Progress",
      tested: "Warehouse Inspection In Progress",
      admin: "Review Result And Send For Approval",
      sales: "Awaiting Sales Approval",
      settlement: "Complete Settlement Details",
    }[claim.status] || "In Progress"
  );
}

const previewShown = (value) =>
  value == null || String(value).trim() === "" ? "-" : formatDisplayDate(value);

function DetailFields({ fields }) {
  return (
    <div className="detail-grid">
      {fields.map(([label, value, breakBefore]) => (
        <div className={`detail-field${breakBefore ? " detail-field-break" : ""}${label === "Remarks" ? " remarks-field" : ""}`} key={label}>
          <span>{label}</span>
          {label === "Remarks" && value ? <RemarksContent value={value} /> : <strong>{previewShown(value)}</strong>}
        </div>
      ))}
    </div>
  );
}
const historyLabels = {
  created: "Claim Reported",
  intake: "Claim Information Updated",
  warehouse: "Warehouse Data Saved",
  "warehouse-bulk-received": "Received In Bulk",
  admin: "Claim Processing Updated",
  approval: "Sales Decision Submitted",
  imported: "Historical Claim Imported",
  cancelled: "Claim Cancelled",
  deleted: "Case Deleted",
};
function CaseHistory({ claimId }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    api(`/api/claims/${encodeURIComponent(claimId)}/history`)
      .then((result) => {
        if (active) setEntries((result.history || []).slice(0, 5));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [claimId]);
  return (
    <div className="preview-section case-history">
      <h3>
        <History size={16} />
        Recent Activity
      </h3>
      {loading ? (
        <div className="history-empty">
          <Spin size="small" />
        </div>
      ) : entries.length ? (
        <Timeline
          items={entries.map((entry, index) => ({
            key: `${entry.at}-${index}`,
            children: (
              <Space direction="vertical" size={0}>
                <Typography.Text strong>
                  {historyLabels[entry.action] ||
                    String(entry.action || "Case Updated")
                      .replace(/-/g, " ")
                      .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </Typography.Text>
                <Typography.Text type="secondary">
                  {entry.actor || "System"} ·{" "}
                  {entry.at
                    ? dayjs(entry.at).format("DD-MM-YYYY, h:mm:ss A")
                    : "Time Not Recorded"}
                </Typography.Text>
              </Space>
            ),
          }))}
        />
      ) : (
        <Empty
          className="compact-empty history-empty"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No Activity Recorded"
        />
      )}
    </div>
  );
}
function CasePhotos({ claimId }) {
  const [photos, setPhotos] = useState({ battery: [], test: [] });
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const id = encodeURIComponent(claimId);
    Promise.all([
      api(`/api/claims/${id}/photos`).catch(() => ({ battery: [], test: [] })),
      api(`/api/claims/${id}/attachments`).catch(() => ({ attachments: [] })),
    ])
      .then(([files, adminFiles]) => {
        if (active) {
          setPhotos({ battery: files.battery || [], test: files.test || [] });
          setAttachments(adminFiles.attachments || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [claimId]);
  const groups = [
    ["Battery Photos", "battery"],
    ["Test Result Photos", "test"],
  ];
  return (
    <Image.PreviewGroup>
      {loading ? (
        <div className="preview-section photo-preview-empty">
          <Spin size="small" />
        </div>
      ) : (
        <>
          <div className="preview-section case-photos">
            <h3>Warehouse Attachments</h3>
            <div className="case-photo-groups">
              {groups.map(([title, key]) => (
                <section key={key}>
                  <div className="case-photo-title">
                    <strong>{title}</strong>
                    <span>{photos[key].length}</span>
                  </div>
                  {photos[key].length ? (
                    <div className="case-photo-grid">
                      {photos[key].map((photo) => (
                        <figure key={photo.id}>
                          <Image
                            src={`data:${photo.type};base64,${photo.base64}`}
                            alt={photo.name || title}
                            preview={{ mask: "Preview" }}
                          />
                          <figcaption>{photo.name || "Photo"}</figcaption>
                        </figure>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      className="compact-empty photo-preview-empty"
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="No Photos Attached"
                    />
                  )}
                </section>
              ))}
            </div>
          </div>
          <div className="preview-section case-photos admin-preview-attachments">
            <h3>Admin Attachments</h3>
            <div className="case-photo-groups admin-attachment-groups">
              <section>
                <div className="case-photo-title">
                  <strong>Supporting Documents</strong>
                  <span>{attachments.length}</span>
                </div>
                {attachments.length ? (
                  <div className="case-photo-grid case-attachment-grid">
                    {attachments.map((file) => {
                      const url = `data:${file.type};base64,${file.base64}`;
                      return file.type?.startsWith("image/") ? (
                        <figure key={file.id}>
                          <Image
                            src={url}
                            alt={file.name || "Admin attachment"}
                            preview={{ mask: "Preview" }}
                          />
                          <figcaption>{file.name || "Image"}</figcaption>
                        </figure>
                      ) : (
                        <a
                          className="case-document-link"
                          href={url}
                          download={file.name || "attachment"}
                          key={file.id}
                          title={file.name}
                        >
                          <FileText size={24} />
                          <span>{file.name || "Attachment"}</span>
                        </a>
                      );
                    })}
                  </div>
                ) : (
                  <Empty
                    className="compact-empty photo-preview-empty"
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="No Admin Attachments"
                  />
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </Image.PreviewGroup>
  );
}
function CasePreview({ claim, onClose, onEdit, onCancelClaim, onDelete }) {
  const warehouse = claim.warehouse || {};
  const admin = claim.admin || {};
  const approval = claim.approval || {};
  const usedMileage = additionalMetrics(claim, admin, warehouse).usedMileage;
  const additionalFields = [
    ["Claim Date", admin.claimDate],
    ["Invoice Date", claim.invoiceDate],
    ["Battery Installed Date", admin.batteryInstalledDate],
    ["Car Model / Variant", admin.carModel],
    ["Vehicle Registration Number", admin.vehicleRegistrationNo],
    ["Vehicle Registration Date", admin.vehicleRegistrationDate],
    ["Previous Installed Mileage", admin.mileage1],
    ["Current Mileage", admin.mileage2],
    ["Used Mileage", usedMileage === "" ? "" : `${usedMileage} KM`],
    ["Direct Replaced S/N", admin.directReplacedSerialNo],
    ["Remarks", admin.remarks1],
  ];
  const hasAttachmentLinks = attachmentLinkRows(admin.attachmentLinks).length > 0;
  const hasAdditionalDetails = hasAttachmentLinks || additionalFields.some(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  return (
    <Modal
      className="case-preview-modal"
      open
      zIndex={1100}
      footer={null}
      closable={false}
      width={1120}
      onCancel={onClose}
      mask={{ closable: true }}
      destroyOnHidden
    >
      <section className="case-preview" aria-label={`Case ${claim.serial}`}>
        <AppButton
          className="sticky-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </AppButton>
        <div className="preview-head">
          <div>
            <span className="eyebrow">Combined Case Record</span>
            <h2>
              <span>{claim.serial}</span>
              <i aria-hidden="true" />
              <span>{previewShown(claim.model)}</span>
            </h2>
            <p>
              {previewShown(claim.customer || claim.dealerName)} | {previewShown(claim.branchName)} | {previewShown(claim.area)}{" "}
              | {previewShown(claim.salesperson)}
            </p>
          </div>
          <div className="preview-actions">
            {onEdit && (
              <AppButton className="secondary" onClick={onEdit}>
                Edit Claim Information
              </AppButton>
            )}
            {onCancelClaim && (
              <AppButton
                className="secondary icon-action danger-action"
                onClick={onCancelClaim}
                aria-label="Cancel Claim"
                title="Cancel Claim"
              >
                <Ban size={17} />
              </AppButton>
            )}
            {onDelete && (
              <AppButton
                className="secondary icon-action danger-action"
                onClick={onDelete}
                aria-label="Delete Case"
                title="Delete Case"
              >
                <Trash2 size={17} />
              </AppButton>
            )}
            <AppButton
              className="secondary icon-action"
              onClick={() => window.print()}
              aria-label="Print Case"
              title="Print Case"
            >
              <Printer size={17} />
            </AppButton>
          </div>
        </div>
        <span className="detail-status">{stageLabel(claim.status)}</span>
        {claim.status === "cancelled" && (
          <div className="preview-section cancellation-section">
            <h3>Cancellation</h3>
            <DetailFields fields={[
              ["Reason", claim.cancellation?.reason],
              ["Cancelled By", claim.cancellation?.cancelledBy],
              [
                "Cancelled Date",
                claim.cancellation?.cancelledAt
                  ? dayjs(claim.cancellation.cancelledAt).format("DD-MM-YYYY, h:mm:ss A")
                  : "",
              ],
            ]} />
          </div>
        )}
        <div className="preview-section claim-information-section">
          <h3>Claim Information</h3>
          <DetailFields
            fields={[
              ["Customer Name", claim.customer || claim.dealerName],
              ["Branch Code", claim.branchName],
              ["Area", claim.area],
              ["CRF No.", claim.crfNo],
              ["Sales Agent", claim.salesperson],
              ["Invoice No.", claim.invoiceNo],
              ["Invoice Date", claim.invoiceDate],
              ["Battery Used Months", claim.batteryUsedMonths],
              ["Battery Model", claim.model],
              ["Brand", claim.itemGroup],
              ["Item Description", claim.itemDescription],
              ["Case No.", claim.caseNumber || claim.id],
            ]}
          />
        </div>
        <div className="preview-section warehouse-preview-section">
          <h3>Warehouse Inspection</h3>
          <DetailFields
            fields={[
              [
                "Date Received",
                warehouse.receivedDate,
              ],
              ["Battery Batch / Code", warehouse.batchCode],
              ["Production Date", warehouse.productDate],
              ["Factory", warehouse.factory],
              ["First Test Date", warehouse.firstTestDate],
              ["Pre-charge OCV", warehouse.preOcv],
              ["Pre-charge CCA", warehouse.preCca],
              ["Pre-charge Result", warehouse.preResult],
              ["Second Test Date", warehouse.secondTestDate, true],
              ["12 Hrs OCV", warehouse.postOcv],
              ["12 Hrs CCA", warehouse.postCca],
              ["After-charge Result", warehouse.postResult || warehouse.result],
              ["Load Test (V)", warehouse.loadTestVoltage, true],
              ["Load Test Result", warehouse.loadTestResult],
              ["Judgment Results", warehouse.judgment, true],
              ["Hydrometer", warehouse.hydrometer],
            ]}
          />
        </div>
        <div className="preview-section">
          <h3>Claim Processing</h3>
          <DetailFields
            fields={[
              ["Result", admin.result],
              ["WAN No.", admin.wanNo],
              ["Replace Item", admin.replaceItem || admin.replaceBrand],
              ["Replace Serial No.", admin.replaceSerialNo],
              ["Settle Date", admin.settleDate],
              ["Pending With Reason", admin.pendingReason],
            ]}
          />
        </div>
        {hasAdditionalDetails && (
          <div className="preview-section">
            <h3>Additional Claim Details</h3>
            <DetailFields fields={additionalFields} />
            {hasAttachmentLinks && (
              <div className="attachment-links-preview" aria-label="Attachment Links">
                <h4>Attachment Links</h4>
                <RemarksContent value={admin.attachmentLinks} separateLinks />
              </div>
            )}
          </div>
        )}
        <div className="preview-section">
          <h3>Salesperson Approval</h3>
          <DetailFields
            fields={[
              ["Decision", approval.decision],
              ["Comments", approval.comments],
              ["Salesperson", approval.approvedBy || claim.salesperson],
              ["Decision Date", approval.decidedAt?.slice(0, 10)],
            ]}
          />
        </div>
        <WarrantyLookup claim={claim} />
        <CasePhotos claimId={claim.id} />
        <CaseHistory claimId={claim.id} />
      </section>
    </Modal>
  );
}

const salesViews = [
  { id: "progress", label: "In Progress" },
  { id: "pending", label: "Awaiting My Review" },
  { id: "history", label: "Review History" },
];
function ClaimViewSwitch({ grouped, onChange }) {
  return (
    <Segmented
      className="claim-view-options"
      aria-label="Claim View"
      value={grouped ? "grouped" : "list"}
      options={[
        { value: "list", label: "List" },
        { value: "grouped", label: "By Company & Branch" },
      ]}
      onChange={value => onChange(value === "grouped")}
    />
  );
}

function ClaimGroupHeading({ group, expanded, groupId, selected, onToggle }) {
  return (
    <button type="button" className="claim-company-heading" aria-expanded={expanded}
      aria-controls={expanded ? groupId : undefined} onClick={onToggle}>
      <ChevronDown size={18} aria-hidden="true" className={expanded ? "expanded" : ""} />
      <span className="claim-company-name">
        {group.company}
        <small className={group.branch ? undefined : "claim-branch-missing"}>
          {group.branch || "No Branch Listed"}
        </small>
      </span>
      <span className="claim-company-meta">
        <strong>{selected > 0 && `${selected} selected · `}{group.claims.length} {group.claims.length === 1 ? "case" : "cases"}</strong>
      </span>
    </button>
  );
}

function SalesApprovals({ claims, onClaimSaved, session }) {
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).get("view") === "progress" ? "progress" : "pending");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [groupMode, setGroupMode] = useState(false);
  const [openGroups, setOpenGroups] = useState({});
  const [groupPages, setGroupPages] = useState({});
  const [preview, setPreview] = useState(null);
  const [review, setReview] = useState(null);
  const [photoClaim, setPhotoClaim] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkClaims, setBulkClaims] = useState(null);
  const [approvingId, setApprovingId] = useState(null);
  const [requestId, setRequestId] = useState(null);
  const [requestComment, setRequestComment] = useState("");
  const requestReviewFromList = async (claim) => {
    if (!requestComment.trim()) { message.error("Enter a reason for review."); return; }
    setApprovingId(claim.id);
    try {
      const result = await api(`/api/claims/${encodeURIComponent(claim.id)}/approval`, {
        method: "PUT",
        body: JSON.stringify({ version: claim.version, data: { decision: "review_requested", comments: requestComment.trim() } }),
      });
      onClaimSaved(result.claim);
      setRequestId(null);
      setRequestComment("");
      setSelectedIds((current) => current.filter((id) => id !== claim.id));
      message.success("Admin review requested");
    } catch (error) { message.error(error.message || "Could not request review."); }
    finally { setApprovingId(null); }
  };
  const pageSize = 10;
  const canApprove = ["master", "owner", "sales"].includes(session.role);
  const canApproveClaim = (claim) => ["master", "owner"].includes(session.role) || (
    session.role === "sales" && String(session.agent || "").toLowerCase() === String(claim.salesperson || "").toLowerCase()
  );
  const categories = useMemo(
    () => ({
      progress: claims.filter((c) =>
        ["reported", "arrived", "tested", "admin"].includes(c.status),
      ),
      pending: claims.filter(
        (c) =>
          c.status === "sales" &&
          (!c.approval?.decision || c.approval.decision === "pending"),
      ),
      history: claims.filter((c) =>
        ["approved", "review_requested"].includes(c.approval?.decision),
      ),
    }),
    [claims],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return categories[view].filter(
      (c) =>
        !needle ||
        `${c.serial} ${c.model} ${c.customer} ${c.dealerName} ${c.branchName || ""} ${c.area} ${c.salesperson} ${c.admin?.result}`
          .toLowerCase()
          .includes(needle),
    );
  }, [categories, view, query]);
  const groups = useMemo(() => groupMode ? groupClaimsByCompanyBranch(filtered, "desc") : [], [filtered, groupMode]);
  const pageLimit = groupMode ? 8 : pageSize;
  const total = groupMode ? groups.length : filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageLimit));
  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    setOpenGroups({});
    setGroupPages({});
  }, [view, query, groupMode]);
  useEffect(() => setPage(current => Math.min(current, pageCount)), [pageCount]);

  const start = (page - 1) * pageLimit;
  const visible = groupMode ? [] : filtered.slice(start, start + pageLimit);
  const visibleGroups = groups.slice(start, start + pageLimit);
  const selectedClaims = categories.pending.filter(claim => selectedIds.includes(claim.id) && canApproveClaim(claim));
  const showBulkActions = view === "pending" && canApprove;
  function renderSelectCases(cases, label, showCount = false) {
    const ids = cases.filter(canApproveClaim).map(claim => claim.id);
    const count = ids.filter(id => selectedIds.includes(id)).length;
    return (
      <Checkbox checked={ids.length > 0 && count === ids.length} indeterminate={count > 0 && count < ids.length}
        disabled={!ids.length} onChange={({ target: { checked } }) => setSelectedIds(current => checked
          ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id)))}>
        {label}{showCount && ` (${ids.length})`}
      </Checkbox>
    );
  }
  const metric = (value, label, tone) => (
    <article>
      <span className={`approval-dot ${tone}`} />
      <Statistic title={label} value={value} groupSeparator="," />
    </article>
  );
  const status = (c) =>
    ["reported", "arrived", "tested", "admin"].includes(c.status)
      ? stageLabel(c.status)
      : c.approval?.decision === "review_requested"
        ? "Review Requested"
        : c.status === "sales"
          ? "Awaiting Sales Approval"
          : "Approved";
  const approveFromList = async (claim) => {
        setApprovingId(claim.id);
        try {
          const result = await api(`/api/claims/${encodeURIComponent(claim.id)}/approval`, {
            method: "PUT",
            body: JSON.stringify({ version: claim.version, data: { decision: "approved", comments: "" } }),
          });
          onClaimSaved(result.claim);
          setSelectedIds((current) => current.filter((id) => id !== claim.id));
          message.success(`${claim.serial} approved`);
        } catch (error) {
          message.error(error.message || "Could not approve this case. Refresh and try again.");
        } finally {
          setApprovingId(null);
        }
  };
  function renderCard(c) {
    const inProgress = [
        "reported",
        "arrived",
        "tested",
        "admin",
      ].includes(c.status),
      decided = ["approved", "review_requested"].includes(
        c.approval?.decision,
      );
    return (
      <article className={`sales-card${view === "pending" && canApproveClaim(c) ? " sales-selectable" : ""}`} key={c.id}>
        {view === "pending" && canApproveClaim(c) && (
          <Checkbox className="sales-case-select" aria-label={`Select ${c.serial}`} checked={selectedIds.includes(c.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, c.id])] : current.filter((id) => id !== c.id))} />
        )}
        <div>
          <AppButton
            className="serial-link"
            onClick={() => setPreview(c)}
          >
            {c.serial}
          </AppButton>
          <div className="case-model">{shown(c.model)}</div>
          <div className="secondary-text">
            Report Date: {shown(c.claimDate)}
          </div>
        </div>
        <div>
          <div className="customer">{shown(c.customer || c.dealerName)}</div>
          {c.branchName && (
            <small className="branch-code sales-branch-code">
              {c.branchName}
            </small>
          )}
          {view !== "pending" && <div className="case-area">{shown(c.area)} · {shown(c.salesperson)}</div>}
        </div>
        {view !== "pending" && <div>
          <div className="stage-title">{status(c)}</div>
          <div className="stage-next">
            {inProgress ? stageDetail(c, view) : shown(c.admin?.result)}
          </div>
        </div>}
        {view === "pending" && (
          <div className="sales-review-facts">
            <div className="sales-review-topline">
              <div className="sales-test-line"><b>Used months</b><span>{shown(c.batteryUsedMonths)}</span></div>
              <AppButton className="sales-photo-quick" onClick={() => setPhotoClaim(c)} aria-label={`View photos for ${c.serial}`} title="View Photos">
                <Images size={16} aria-hidden="true" /><span>Photos</span>
              </AppButton>
            </div>
            <div className="sales-test-line"><b>Before charge</b><span>{shown(c.warehouse?.preOcv)} V · {shown(c.warehouse?.preCca)} CCA</span><span>{shown(c.warehouse?.preResult)}</span></div>
            <div className="sales-test-line"><b>After charge</b><span>{shown(c.warehouse?.postOcv)} V · {shown(c.warehouse?.postCca)} CCA</span><span>{shown(c.warehouse?.postResult || c.warehouse?.result)}</span></div>
            <div className="sales-proposed"><span>Result</span><strong>{shown(c.admin?.result)}</strong></div>
            <div className="sales-remarks" aria-label="Additional claim details remarks">
              <span>Remarks</span><span>{shown(c.admin?.remarks1)}</span>
            </div>
          </div>
        )}
        <div className="sales-card-actions">
        {view === "pending" && canApproveClaim(c) && <>
          <Popconfirm placement="topLeft" title={`Approve ${c.serial}?`} okText="Approve" cancelText="Cancel" onConfirm={() => approveFromList(c)} disabled={!!approvingId}>
            <AppButton className="primary" loading={approvingId === c.id} disabled={!!approvingId}>Approve</AppButton>
          </Popconfirm>
          <AppButton className="secondary" disabled={!!approvingId} onClick={() => { setRequestId(c.id); setRequestComment(""); }}>Request Review</AppButton>
        </>}
        <AppButton
          className={
            "secondary"
          }
          onClick={() => (inProgress || view === "pending" ? setPreview(c) : setReview(c))}
        >
          {inProgress
            ? "View Case"
            : decided ? "View Decision" : "View Details"}
        </AppButton>
        {view !== "pending" && <AppButton className="secondary" onClick={() => setPhotoClaim(c)} aria-label={`View photos for ${c.serial}`}>
          <Images size={16} aria-hidden="true" /> Photos
        </AppButton>}
        </div>
        {requestId === c.id && <div className="sales-inline-review">
          <label htmlFor={`review-${c.id}`}>Reason for admin review</label>
          <Input.TextArea id={`review-${c.id}`} value={requestComment} onChange={(event) => setRequestComment(event.target.value)} rows={2} maxLength={2000} disabled={!!approvingId} />
          <Space><AppButton className="primary" loading={approvingId === c.id} disabled={!!approvingId || !requestComment.trim()} onClick={() => requestReviewFromList(c)}>Send Request</AppButton><AppButton disabled={!!approvingId} onClick={() => setRequestId(null)}>Cancel</AppButton></Space>
        </div>}
      </article>
    );
  }
  return (
    <>
      <section className="sales-metrics">
        {metric(categories.pending.length, "Pending Approval", "amber")}
        {metric(
          claims.filter((c) => c.approval?.decision === "approved").length,
          "Approved",
          "green",
        )}
        {metric(
          claims.filter((c) => c.approval?.decision === "review_requested")
            .length,
          "Review Requested",
          "red",
        )}
      </section>
      <section className="surface workspace sales-workspace">
        <div className="list-toolbar">
          <StatusTabs
            label="Sales Approval Status"
            className="sales-status-tabs"
            activeKey={view}
            onChange={setView}
            items={salesViews.map((item) => ({
              ...item,
              count: categories[item.id].length,
            }))}
          />
          <div className="sales-toolbar-actions">
            <SearchInput
              className="app-search-input workspace-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search Claim Or Salesperson"
              allowClear
            />
            {["master", "owner", "admin"].includes(session.role) && <NotifySalesperson claims={claims} session={session} />}
          </div>
        </div>
        <div className="progress-subfilters-react claims-filter-row sales-view-row">
          <div className="sales-view-control">
            <span>View</span>
            <ClaimViewSwitch grouped={groupMode} onChange={setGroupMode} />
          </div>
        </div>
        {showBulkActions && (
          <div className="sales-bulk-bar">
            {!groupMode && renderSelectCases(visible, "Select This Page")}
            <span>{selectedClaims.length} Selected</span>
            {selectedClaims.length > 0 && <AppButton type="text" onClick={() => setSelectedIds([])}>Clear</AppButton>}
            <AppButton className="primary" disabled={!selectedClaims.length} onClick={() => setBulkClaims(selectedClaims)}><Check size={16} /> Approve Selected</AppButton>
          </div>
        )}
        {groupMode && <div className="claim-group-summary">{filtered.length.toLocaleString()} cases · {groups.length.toLocaleString()} groups</div>}
        <div className="sales-list">
          {groupMode ? visibleGroups.map((group, index) => {
            const groupId = `sales-claim-group-${page}-${index}`;
            const expanded = !!openGroups[group.key];
            const groupPage = Math.min(groupPages[group.key] || 1, Math.ceil(group.claims.length / pageSize));
            const offset = (groupPage - 1) * pageSize;
            const selected = showBulkActions ? group.claims.filter(claim => selectedIds.includes(claim.id)).length : 0;
            return (
              <section className="claim-company-group" key={group.key}>
                <ClaimGroupHeading group={group} expanded={expanded} groupId={groupId} selected={selected}
                  onToggle={() => setOpenGroups(current => ({ ...current, [group.key]: !current[group.key] }))} />
                {expanded && <div id={groupId}>
                  {showBulkActions && <div className="claim-select-group">{renderSelectCases(group.claims, "Select Group", true)}</div>}
                  {group.claims.slice(offset, offset + pageSize).map(renderCard)}
                  {group.claims.length > pageSize && (
                    <AppPagination page={groupPage} total={group.claims.length} pageSize={pageSize}
                      onChange={next => setGroupPages(current => ({ ...current, [group.key]: next }))} />
                  )}
                </div>}
              </section>
            );
          }) : visible.map(renderCard)}
        </div>
        {!total && (
          <div className="empty">
            <Check size={22} />
            <strong>No Approvals Found</strong>
            <span>There Are No Cases In This View.</span>
          </div>
        )}
        <AppPagination
          page={page}
          total={total}
          pageSize={pageLimit}
          onChange={setPage}
        />
      </section>
      {preview && (
        <CasePreview claim={preview} onClose={() => setPreview(null)} />
      )}{" "}
      {photoClaim && (
        <SalesPhotoPreview claim={photoClaim} onClose={() => setPhotoClaim(null)} />
      )}
      {review && (
        <ApprovalForm
          claim={review}
          canApprove={canApproveClaim(review)}
          onClose={() => setReview(null)}
          onSaved={onClaimSaved}
        />
      )}
      {bulkClaims && (
        <BulkApprovalDialog
          claims={bulkClaims}
          onClose={() => setBulkClaims(null)}
          onClaimSaved={(claim) => {
            onClaimSaved(claim);
            setSelectedIds((current) => current.filter((id) => id !== claim.id));
          }}
        />
      )}
    </>
  );
}

function DeleteClaimDialog({ claim, onCancel, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/claims/${encodeURIComponent(claim.id)}/delete`, {
        method: "POST",
        body: JSON.stringify({ version: claim.version }),
      });
      onDeleted(claim.id);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      zIndex={1200}
      title="Delete Case?"
      okText="Delete Case"
      cancelText="Cancel"
      okButtonProps={{ danger: true, loading: busy }}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      mask={{ closable: !busy }}
      onOk={remove}
      onCancel={onCancel}
    >
      <p>
        <strong>{claim.serial}</strong>
        {claim.model ? ` | ${claim.model}` : ""}
      </p>
      <p>
        The case will be removed from lists and reports. Its record and photos
        will remain retained in the database.
      </p>
      {error && (
        <Alert className="app-alert" type="error" showIcon message={error} />
      )}
    </Modal>
  );
}

function CancelClaimDialog({ claim, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function cancelClaim() {
    const value = reason.trim();
    if (!value) {
      setError("Enter a cancellation reason.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/claims/${encodeURIComponent(claim.id)}/cancel`, {
        method: "POST",
        body: JSON.stringify({ version: claim.version, reason: value }),
      });
      onCancelled(result.claim);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      zIndex={1200}
      title="Cancel Claim?"
      okText="Cancel Claim"
      cancelText="Keep Claim"
      okButtonProps={{ danger: true, loading: busy }}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      mask={{ closable: !busy }}
      onOk={cancelClaim}
      onCancel={onClose}
    >
      <p><strong>{claim.serial}</strong>{claim.model ? ` | ${claim.model}` : ""}</p>
      <p>The case will remain searchable and viewable, but no further workflow actions will be allowed.</p>
      <Input.TextArea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Cancellation reason"
        rows={4}
        maxLength={2000}
        disabled={busy}
        autoFocus
      />
      {error && <Alert className="app-alert" type="error" showIcon message={error} />}
    </Modal>
  );
}

function progressFilters(view) {
  if (view === "arrived")
    return [
      { id: "all", label: "All", test: () => true },
      {
        id: "first",
        label: "Awaiting First Test",
        test: (claim) => !claim.warehouse?.firstTestDate,
      },
      {
        id: "second",
        label: "Awaiting Second Test",
        test: (claim) =>
          !!claim.warehouse?.firstTestDate && !claim.warehouse?.secondTestDate,
      },
    ];
  if (view === "admin")
    return [
      { id: "all", label: "All", test: () => true },
      {
        id: "not-sent",
        label: "Result Not Sent",
        test: (claim) =>
          claim.status === "admin" &&
          claim.approval?.decision !== "review_requested",
      },
      {
        id: "review",
        label: "Review Requested",
        test: (claim) =>
          claim.status === "admin" &&
          claim.approval?.decision === "review_requested",
      },
      {
        id: "approved",
        label: "Approved / Settlement Pending",
        test: (claim) => claim.status === "settlement",
      },
    ];
  return [];
}

function Claims({ claims, session, onClaimSaved, onClaimDeleted }) {
  const [autoCountClaims, setAutoCountClaims] = useState(null);
  const [warrantyLookupOpen, setWarrantyLookupOpen] = useState(false);
  function openAutoCount(items) {
    const approved = items.filter(claim => claim.approval?.decision === "approved" && claim.status !== "cancelled");
    if (!approved.length) {
      message.warning("Select approved cases to copy.");
      return;
    }
    if (new Set(approved.map(groupKeyForClaim)).size > 1) {
      message.warning("Select cases from one company and branch for each Delivery Order.");
      return;
    }
    setAutoCountClaims(approved);
  }
  const [query, setQuery] = useState("");
  const [overviewFilter, setOverviewFilter] = useState(null);
  const [view, setView] = useState("all");
  const [subfilter, setSubfilter] = useState("all");
  const [sort, setSort] = useState("desc");
  const [groupMode, setGroupMode] = useState(false);
  const [groupPages, setGroupPages] = useState({});
  const [expandedGroupKeys, setExpandedGroupKeys] = useState([]);
  const [page, setPage] = useState(1);
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [claimForm, setClaimForm] = useState(null);
  const [adminClaim, setAdminClaim] = useState(null);
  const [warehouseClaim, setWarehouseClaim] = useState(null);
  const [deleteClaim, setDeleteClaim] = useState(null);
  const [cancelClaim, setCancelClaim] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [receiveDate, setReceiveDate] = useState(dayjs());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [completionResult, setCompletionResult] = useState(null);
  const settlementView = view === "admin" && subfilter === "approved";
  const completionMissing = (claim) => [claim.approval?.decision !== "approved" && "Sales Approval", !String(claim.admin?.result || "").trim() && "Result", !String(claim.admin?.settleDate || "").trim() && "Settle Date"].filter(Boolean);
  const canManage = ["master", "owner", "admin"].includes(session.role);
  const canRunWarehouse = ["master", "owner", "admin", "warehouse_preview"].includes(session.role);
  const canViewAdminProcess = canRunWarehouse;
  const pageSize = 10;
  const groupPageSize = 8;

  useEffect(() => {
    import("@zxing/browser");
  }, []);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        claimViews.map((item) => [
          item.id,
          item.statuses
            ? claims.filter((c) => item.statuses.includes(c.status)).length
            : claims.length,
        ]),
      ),
    [claims],
  );
  const baseFiltered = useMemo(() => {
    const statuses = claimViews.find((item) => item.id === view)?.statuses;
    const needle = query.trim().toLowerCase();
    return claims.filter(
      (c) =>
        (!statuses || statuses.includes(c.status)) &&
        (!overviewFilter || matchesOverview(c, overviewFilter)) &&
        (!needle ||
          `${c.serial} ${c.customer} ${c.dealerName} ${c.branchName} ${c.area} ${c.salesperson} ${c.model}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [claims, query, view, overviewFilter]);
  const subfilters = progressFilters(view);
  const activeSubfilter =
    subfilters.find((item) => item.id === subfilter) || subfilters[0];
  const filtered = activeSubfilter
    ? baseFiltered.filter(activeSubfilter.test)
    : baseFiltered;
  const companyGroups = useMemo(() => groupMode ? groupClaimsByCompanyBranch(filtered, sort) : [], [filtered, groupMode, sort]);
  const visibleGroups = companyGroups.slice((page - 1) * groupPageSize, page * groupPageSize);
  const visible = useMemo(() => groupMode ? [] : sortClaims(filtered, sort).slice((page - 1) * pageSize, page * pageSize), [filtered, groupMode, sort, page]);
  const pageCount = Math.max(1, Math.ceil((groupMode ? companyGroups.length : filtered.length) / (groupMode ? groupPageSize : pageSize)));
  const activeAdminGroup = groupMode && view === "admin" && adminClaim ? companyGroups.find((group) => group.key === groupKeyForClaim(adminClaim)) : null;
  const activeAdminIndex = activeAdminGroup?.claims.findIndex((claim) => claim.id === adminClaim?.id) ?? -1;
  const nextAdminClaim = activeAdminIndex >= 0 ? activeAdminGroup?.claims[activeAdminIndex + 1] || null : null;
  const bulkEnabled = (settlementView && canManage) || (view === "reported" && canRunWarehouse);
  function selectCases(items, label) {
    const ids = items.filter(c => settlementView ? c.status === "settlement" : c.status === "reported" && !c.warehouse?.receivedDate).map(c => c.id);
    const count = ids.filter(id => selectedIds.includes(id)).length;
    return (
      <Checkbox checked={!!ids.length && count === ids.length} indeterminate={count > 0 && count < ids.length}
        disabled={completionBusy || bulkBusy || !ids.length}
        onChange={({ target: { checked } }) => setSelectedIds(current => checked
          ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id)))}>
        {label}{groupMode && ` (${ids.length})`}
      </Checkbox>
    );
  }
  useEffect(() => setPage(current => Math.min(current, pageCount)), [pageCount]);
  useEffect(() => setSubfilter("all"), [view]);
  useEffect(() => {
    setPage(1);
    setGroupPages({});
  }, [query, view, subfilter, sort, groupMode, overviewFilter]);
  useEffect(() => {
    setExpandedGroupKeys([]);
    setSelectedIds([]);
  }, [view, subfilter, query, overviewFilter, groupMode]);
  async function completeCases(items) {
    setCompletionBusy(true);
    setCompletionResult(null);
    const errors = [];
    let completed = 0;
    try {
      for (const claim of items) {
        const missing = completionMissing(claim);
        if (claim.status !== "settlement" || missing.length) {
          errors.push(`${claim.serial}: ${missing.join(", ") || "No longer awaiting settlement"}`);
          continue;
        }
        try {
          // Preserve supporting documents when using the existing admin endpoint.
          const documents = await api(`/api/claims/${encodeURIComponent(claim.id)}/attachments`);
          const result = await api(`/api/claims/${encodeURIComponent(claim.id)}/admin`, {
            method: "PUT",
            body: JSON.stringify({ version: claim.version, action: "complete", data: claim.admin, files: documents.attachments || [] }),
          });
          onClaimSaved(result.claim);
          setSelectedIds((current) => current.filter((id) => id !== claim.id));
          completed++;
        } catch (err) { errors.push(`${claim.serial}: ${err.message}`); }
      }
      setCompletionResult({ completed, errors });
      if (completed) message.success(`${completed} case${completed === 1 ? "" : "s"} completed`);
    } finally { setCompletionBusy(false); }
  }
  async function bulkReceive() {
    setBulkBusy(true);
    setBulkResult(null);
    try {
      const selected = claims.filter((claim) => selectedIds.includes(claim.id));
      const result = await api("/api/claims/bulk-receive", {
        method: "POST",
        body: JSON.stringify({
          receivedDate: receiveDate.format("YYYY-MM-DD"),
          items: selected.map(({ id, version }) => ({ id, version })),
        }),
      });
      (result.claims || []).forEach(onClaimSaved);
      setSelectedIds((current) => current.filter((id) => !(result.claims || []).some((claim) => claim.id === id)));
      setBulkResult({ received: result.claims?.length || 0, failed: result.errors?.length || 0 });
      if (!result.errors?.length) {
        message.success("Cases Updated");
      }
      if (!result.errors?.length) setBulkOpen(false);
    } catch (err) {
      setBulkResult({ error: err.message });
    } finally {
      setBulkBusy(false);
    }
  }
  const renderClaimCard = (c) => (
    <article className="claim-card" key={c.id}>
      {((view === "reported" && canRunWarehouse) || (settlementView && canManage)) && (
        <Checkbox
          className="claim-select"
          checked={selectedIds.includes(c.id)}
          disabled={completionBusy || (!settlementView && (c.status !== "reported" || !!c.warehouse?.receivedDate))}
          aria-label={`Select ${c.caseNumber || c.serial}`}
          onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, c.id] : current.filter((id) => id !== c.id))}
        />
      )}
      <div className="claim-identity">
        <AppButton
          className="serial-link"
          title="Open Case Preview"
          onClick={() => setSelectedClaim(c)}
        >
          {c.serial}
        </AppButton>
        <div className="case-model">
          {c.model || "Model Not Recorded"}
        </div>
        <div className="secondary-text">
          Report Date: {shown(c.claimDate)}
        </div>
      </div>
      <div className="claim-party">
        {!groupMode && <>
          <div className="customer">{c.customer || c.dealerName || "Customer Not Recorded"}</div>
          {c.branchName && <small className="branch-code claim-branch-code">{c.branchName}</small>}
        </>}
        <div className="case-area">{c.area || "Area Not Recorded"}</div>
        <div className="case-agent">
          {c.salesperson || "Sales Agent Not Recorded"}
        </div>
      </div>
      <div className="stage-wrap">
        <div>
          <div className="stage-title">{stageLabel(c.status)}</div>
          <div className="stage-next">{stageDetail(c, view)}</div>
          {view === "admin" && subfilter === "review" && c.approval?.comments?.trim() && (
            <div className="sales-review-comment">
              <strong>Sales Review Comments</strong>
              <span>{c.approval.comments}</span>
            </div>
          )}
          {settlementView && <>
            <div className="stage-next">Result: {shown(c.admin?.result)}</div>
            <div className="stage-next">Settle Date: {shown(c.admin?.settleDate)} · WAN: {shown(c.admin?.wanNo)}</div>
            <div className="stage-next">{completionMissing(c).length ? `Missing: ${completionMissing(c).join(", ")}` : "Ready to complete"}</div>
          </>}
          {["admin", "settlement"].includes(c.status) && c.admin?.pendingReason && (
            <div className="stage-pending-reason">
              Pending: {c.admin.pendingReason}
            </div>
          )}
        </div>
      </div>
      {canRunWarehouse && c.status !== "cancelled" && (
        <div className="row-actions">
          <AppButton
            className="secondary"
            onClick={() => setWarehouseClaim(c)}
          >
            Warehouse Data
          </AppButton>
          {canViewAdminProcess && (
            <AppButton
              className="secondary"
              onClick={() => setAdminClaim(c)}
            >
              {settlementView && canManage ? "Edit Settlement" : canManage ? "Admin Process" : "View Admin Process"}
            </AppButton>
          )}
          {settlementView && canManage && <Popconfirm placement="topLeft" title={`Complete ${c.serial}?`} okText="Complete" disabled={completionBusy || completionMissing(c).length > 0} onConfirm={() => completeCases([c])}>
            <AppButton className="primary" disabled={completionBusy || completionMissing(c).length > 0}>Complete</AppButton>
          </Popconfirm>}
          {canManage && c.approval?.decision === "approved" && (
            <AppButton className="secondary" onClick={() => openAutoCount([c])}>Copy for AutoCount</AppButton>
          )}
        </div>
      )}
    </article>
  );
  return (
    <>
      <div className="top-actions">
        <AppButton className="secondary" icon={<SearchIcon size={17} />} onClick={() => setWarrantyLookupOpen(true)}>
          Warranty Lookup
        </AppButton>
        <AppButton
          className="secondary"
          icon={<FileText size={17} />}
          onClick={() => setReportOpen(true)}
        >
          Reports
        </AppButton>
        {canManage && (
          <AppButton
            className="primary"
            icon={<Plus size={17} />}
            onClick={() => setClaimForm({})}
          >
            New Claim
          </AppButton>
        )}
      </div>
      <ClaimsOverview claims={claims} selectedFilter={overviewFilter} onDrill={(filter) => { setView("all"); setSubfilter("all"); setQuery(""); setPage(1); setOverviewFilter(filter); }} />
      <section className="surface workspace">
        <div className="list-toolbar">
          <StatusTabs
            label="Claim Progress"
            activeKey={view}
            onChange={(next) => { setView(next); setOverviewFilter(null); }}
            items={claimViews.map((item) => ({
              ...item,
              count: counts[item.id],
            }))}
          />
          <div className="workspace-list-actions">
            <Tooltip title="Scan Code 39 Barcode">
              <AppButton
                className="secondary mobile-scan-button"
                icon={<ScanLine size={18} />}
                aria-label="Scan Code 39 Barcode"
                onClick={() => setScannerOpen(true)}
              />
            </Tooltip>
            <SearchInput
              className="app-search-input workspace-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Case"
              allowClear
            />
          </div>
        </div>
        {scannerOpen && (
          <MobileCodeScanner
            open={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onScanned={(value) => {
              setQuery(value);
              setPage(1);
            }}
          />
        )}
        <div className="progress-subfilters-react claims-filter-row">
          {!!subfilters.length && (
            <Segmented
              value={subfilter}
              onChange={setSubfilter}
              options={subfilters.map((item) => ({
                value: item.id,
                label: item.label,
              }))}
            />
          )}
          <div className="claims-filter-actions">
            <span>View</span>
            <ClaimViewSwitch grouped={groupMode} onChange={(grouped) => {
              if (!grouped && !claimSortOptions.some(option => option.value === sort)) {
                setSort("desc");
              }
              setGroupMode(grouped);
            }} />
            <span>Sort</span>
            <Select className="claims-date-sort" value={sort} onChange={setSort}
              aria-label="Sort Claims" options={groupMode ? groupSortOptions : claimSortOptions} />
          </div>
        </div>
        {bulkEnabled && <div className="bulk-receive-bar">
          {!groupMode && selectCases(visible, "Select This Page")}
          <span aria-live="polite">{selectedIds.length.toLocaleString()} selected</span>
          {groupMode && !!selectedIds.length && <AppButton disabled={completionBusy || bulkBusy} onClick={() => setSelectedIds([])}>Clear Selection</AppButton>}
          <div className="bulk-receive-actions">
          {settlementView && <AppButton className="secondary" disabled={!selectedIds.length}
            onClick={() => openAutoCount(claims.filter(claim => selectedIds.includes(claim.id)))}>Copy for AutoCount</AppButton>}
          {settlementView
            ? <AppButton className="primary" disabled={completionBusy || !selectedIds.length} onClick={() => { setCompletionResult(null); setCompletionOpen(true); }}>Complete</AppButton>
            : <AppButton className="primary" disabled={!selectedIds.length} onClick={() => { setBulkResult(null); setBulkOpen(true); }}>Mark As Received</AppButton>}
          </div>
        </div>}
        {settlementView && completionResult?.errors.length > 0 && !completionOpen && <Alert type={completionResult.errors.length ? "warning" : "success"} showIcon message={`${completionResult.completed} completed`} description={completionResult.errors.map((error) => <div key={error}>{error}</div>)} />}
        {overviewFilter && <div className="overview-filter-bar"><strong>Showing: {overviewFilter.label}</strong><span>{filtered.length.toLocaleString()} cases</span><AppButton onClick={() => { setOverviewFilter(null); setPage(1); }}>Clear Filter</AppButton></div>}
        {groupMode && <div className="claim-group-summary">{filtered.length.toLocaleString()} cases · {companyGroups.length.toLocaleString()} groups</div>}
        <div className="claim-list">
          {groupMode ? visibleGroups.map((group, index) => {
            const expanded = expandedGroupKeys.includes(group.key);
            const groupId = `claim-company-group-${page}-${index}`;
            const groupPage = Math.min(groupPages[group.key] || 1, Math.ceil(group.claims.length / pageSize));
            const selected = bulkEnabled ? group.claims.filter(c => selectedIds.includes(c.id)).length : 0;
            return (
              <section className="claim-company-group" key={group.key}>
                <ClaimGroupHeading group={group} expanded={expanded} groupId={groupId} selected={selected}
                  onToggle={() => setExpandedGroupKeys(current => expanded ? current.filter(key => key !== group.key) : [...current, group.key])} />
                {expanded && <div id={groupId} className="claim-company-cases">
                  {bulkEnabled && <div className="claim-select-group">{selectCases(group.claims, "Select Group")}</div>}
                  {group.claims.slice((groupPage - 1) * pageSize, groupPage * pageSize).map(renderClaimCard)}
                  {group.claims.length > pageSize && <AppPagination page={groupPage} total={group.claims.length} pageSize={pageSize}
                    onChange={next => {
                      setGroupPages(current => ({ ...current, [group.key]: next }));
                      document.getElementById(groupId)?.previousElementSibling?.scrollIntoView({ block: "start" });
                    }} />}
                </div>}
              </section>
            );
          }) : visible.map(renderClaimCard)}
        </div>
        {!filtered.length && (
          <div className="empty">
            <SearchIcon size={22} />
            <strong>No Claims Found</strong>
            <span>Try Another Search Or Status.</span>
          </div>
        )}
        <AppPagination
          page={page}
          total={groupMode ? companyGroups.length : filtered.length}
          pageSize={groupMode ? groupPageSize : pageSize}
          onChange={setPage}
        />
      </section>
      {autoCountClaims && <AutoCountCopy claims={autoCountClaims} onClose={() => setAutoCountClaims(null)} />}
      {warrantyLookupOpen && <Modal title="Warranty Lookup" open width={850} onCancel={() => setWarrantyLookupOpen(false)}
        footer={<AppButton className="secondary" onClick={() => setWarrantyLookupOpen(false)}>Close</AppButton>}>
        <WarrantyLookup />
      </Modal>}
      <Modal title={completionResult ? "Completion Results" : "Complete Selected Cases"} open={completionOpen} okText="Complete Ready Cases" cancelText={completionResult ? "Close" : "Back"} confirmLoading={completionBusy} okButtonProps={{ disabled: completionBusy || !claims.some((claim) => selectedIds.includes(claim.id) && claim.status === "settlement" && !completionMissing(claim).length), style: completionResult ? { display: "none" } : undefined }} cancelButtonProps={{ disabled: completionBusy }} closable={!completionBusy} mask={{ closable: !completionBusy }} onCancel={() => !completionBusy && setCompletionOpen(false)} onOk={() => completeCases(claims.filter((claim) => selectedIds.includes(claim.id)))}>
        {!completionResult && <p>{claims.filter((claim) => selectedIds.includes(claim.id) && claim.status === "settlement" && !completionMissing(claim).length).length} ready to complete. Cases with missing details will remain pending.</p>}
        {!completionResult && claims.filter((claim) => selectedIds.includes(claim.id) && completionMissing(claim).length).map((claim) => <div key={claim.id}>{claim.serial}: Missing {completionMissing(claim).join(", ")}</div>)}
        {completionResult && <Alert showIcon type={completionResult.errors.length ? "warning" : "success"} message={`${completionResult.completed} completed`} description={completionResult.errors.map((error) => <div key={error}>{error}</div>)} />}
      </Modal>
      {selectedClaim && (
        <CasePreview
          claim={selectedClaim}
          onClose={() => setSelectedClaim(null)}
          onEdit={
            canManage && selectedClaim.status !== "cancelled"
              ? () => {
                  setClaimForm(selectedClaim);
                  setSelectedClaim(null);
                }
              : null
          }
          onCancelClaim={canManage && selectedClaim.status !== "cancelled" ? () => setCancelClaim(selectedClaim) : null}
          onDelete={canManage ? () => setDeleteClaim(selectedClaim) : null}
        />
      )}
      {claimForm && (
        <ClaimForm
          claim={claimForm.id ? claimForm : null}
          claims={claims}
          onClose={() => setClaimForm(null)}
          onSaved={onClaimSaved}
        />
      )}
      {adminClaim && (
        <AdminProcess
          key={adminClaim.id}
          claim={adminClaim}
          readOnly={!canManage}
          onClose={() => setAdminClaim(null)}
          onSaved={onClaimSaved}
          nextClaim={canManage ? nextAdminClaim : null}
          onNext={(next) => setAdminClaim(next)}
        />
      )}
      {warehouseClaim && (
        <WarehouseData
          claim={warehouseClaim}
          onClose={() => setWarehouseClaim(null)}
          onSaved={onClaimSaved}
        />
      )}
      {reportOpen && (
        <Suspense fallback={<div className="loading-block"><Spin size="large" /></div>}><ReportPanel claims={claims} onClose={() => setReportOpen(false)} onOpenClaim={(claimId) => { setSelectedClaim(claims.find((claim) => claim.id === claimId) || null); }} /></Suspense>
      )}
      {deleteClaim && (
        <DeleteClaimDialog
          claim={deleteClaim}
          onCancel={() => setDeleteClaim(null)}
          onDeleted={(id) => {
            setDeleteClaim(null);
            setSelectedClaim(null);
            onClaimDeleted(id);
          }}
        />
      )}
      {cancelClaim && (
        <CancelClaimDialog
          claim={cancelClaim}
          onClose={() => setCancelClaim(null)}
          onCancelled={(claim) => {
            setCancelClaim(null);
            setSelectedClaim(null);
            onClaimSaved(claim);
            setView("cancelled");
          }}
        />
      )}
      <Modal
        title="Mark Cases As Received"
        open={bulkOpen}
        okText="Confirm Received"
        confirmLoading={bulkBusy}
        okButtonProps={{ disabled: !receiveDate || !selectedIds.length }}
        onOk={bulkReceive}
        onCancel={() => !bulkBusy && setBulkOpen(false)}
      >
        <p>Update {selectedIds.length.toLocaleString()} selected case{selectedIds.length === 1 ? "" : "s"} and move them to Warehouse Inspecting.</p>
        <label className="bulk-date-field">
          <span>Date Received</span>
          <DatePicker value={receiveDate} onChange={setReceiveDate} format="DD-MM-YYYY" allowClear={false} />
        </label>
        {bulkResult?.error && <Alert type="error" showIcon message={bulkResult.error} />}
        {bulkResult && !bulkResult.error && <Alert type={bulkResult.failed ? "warning" : "success"} showIcon message={`${bulkResult.received} received successfully${bulkResult.failed ? `; ${bulkResult.failed} could not be updated.` : "."}`} />}
      </Modal>
    </>
  );
}

function App() {
  const [session, setSession] = useState(undefined);
  const [claims, setClaims] = useState([]);
  const [stockSourceClaim, setStockSourceClaim] = useState(null);
  const [page, setPage] = useState("claims");
  const [error, setError] = useState("");
  async function load(user) {
    setError("");
    setSession(user);
    if (!user) return;
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    const allowedPages = pagesForRole(user.role);
    setPage(allowedPages.some((item) => item.id === requestedPage) ? requestedPage : allowedPages[0].id);
    try {
      setClaims((await api("/api/claims")).claims || []);
    } catch (err) {
      setError(err.message);
    }
  }
  useEffect(() => {
    api("/api/session", { timeoutMs: 12000 })
      .then((result) => load(result.user))
      .catch((err) => {
        setError(err.message);
        setSession(null);
      });
  }, []);
  useEffect(() => {
    if (!session) return;
    let active = true;
    const refresh = () =>
      api("/api/claims")
        .then((result) => {
          if (!active) return;
          const incoming = result.claims || [];
          setClaims((current) => {
            const unchanged =
              current.length === incoming.length &&
              current.every(
                (claim, index) =>
                  claim.id === incoming[index]?.id &&
                  claim.version === incoming[index]?.version,
              );
            return unchanged ? current : incoming;
          });
        })
        .catch(() => {});
    const timer = setInterval(refresh, 15000);
    const resume = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [session?.id]);
  async function signOut() {
    try {
      await api("/api/logout", { method: "POST", body: "{}" });
    } finally {
      setAuthToken("");
    }
    setSession(null);
    setClaims([]);
  }
  if (session === undefined)
    return (
      <div className="loading">
        <Spin size="large" description="Loading Battery Claim App...">
          <span className="loading-placeholder" />
        </Spin>
      </div>
    );
  if (!session) return <SignIn onSuccess={load} startupError={error} />;
  const allowed = pagesForRole(session.role);
  return (
    <div className="app">
      <header>
        <div className="brand">
          <img className="brand-logo" src={brandLogo} alt="Kai Shen" />
          <strong>Battery Claim App</strong>
        </div>
        <div className="account">
          <span>
            {session.name || session.username} <small>{roleLabel(session.role)}</small>
          </span>
          <AppButton className="icon" onClick={signOut} title="Sign Out">
            <LogOut size={18} />
          </AppButton>
        </div>
      </header>
      <nav>
        <Tabs
          className="main-tabs"
          activeKey={page}
          onChange={setPage}
          items={allowed.map((item) => {
            const Icon = item.icon;
            return {
              key: item.id,
              label: (
                <>
                  <Icon />
                  <span>{item.label}</span>
                </>
              ),
            };
          })}
        />
      </nav>
      <main className="content">
        {error && (
          <Alert className="app-alert" type="error" showIcon message={error} />
        )}
        {page === "claims" ? (
          <Claims
            claims={claims}
            session={session}
            onClaimSaved={(claim) =>
              setClaims((current) => [
                claim,
                ...current.filter((item) => item.id !== claim.id),
              ])
            }
            onClaimDeleted={(id) =>
              setClaims((current) => current.filter((item) => item.id !== id))
            }
          />
        ) : page === "stock" ? (
          <Suspense fallback={<div className="loading-block"><Spin size="large" /></div>}>
            <BatteryStock session={session} claims={claims} onOpenClaim={setStockSourceClaim} />
          </Suspense>
        ) : page === "sales" ? (
          <SalesApprovals
            claims={claims}
            session={session}
            onClaimSaved={(claim) =>
              setClaims((current) => [
                claim,
                ...current.filter((item) => item.id !== claim.id),
              ])
            }
          />
        ) : (
          <Suspense
            fallback={
              <div className="loading-block">
                <Spin size="large" />
              </div>
            }
          >
            <ManagementDashboard
              claims={claims}
              session={session}
              CasePreviewComponent={CasePreview}
            />
          </Suspense>
        )}
      </main>
      {stockSourceClaim && <CasePreview claim={stockSourceClaim} onClose={() => setStockSourceClaim(null)} />}
      <BackToTop />
    </div>
  );
}

export default App;
