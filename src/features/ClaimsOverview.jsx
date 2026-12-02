import { useMemo } from "react";
import { Button } from "antd";
import dayjs from "dayjs";
import "./ClaimsOverview.css";

const stages = [
  { label: "Collection", statuses: ["reported"] },
  { label: "Warehouse", statuses: ["arrived", "tested"] },
  { label: "Admin", statuses: ["admin"] },
  { label: "Sales", statuses: ["sales"] },
  { label: "Settlement", statuses: ["settlement"] },
];
const active = (claim) => !["complete", "cancelled"].includes(claim.status);
const reportMonth = (claim) => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(claim.claimDate || "") ? claim.claimDate.slice(0, 7) : "unknown";
export function matchesOverview(claim, filter) {
  return (!filter.beforeMonth || (reportMonth(claim) !== "unknown" && reportMonth(claim) < filter.beforeMonth)) && (!filter.completedMonth || (claim.completedAt && dayjs(claim.completedAt).format("YYYY-MM") === filter.completedMonth)) && (!filter.month || reportMonth(claim) === filter.month) && (filter.statuses ? filter.statuses.includes(claim.status) : active(claim));
}
export default function ClaimsOverview({ claims, onDrill, selectedFilter }) {
  const open = useMemo(() => claims.filter(active), [claims]);
  const months = useMemo(() => [...new Set(open.map(reportMonth))].sort((a,b) => a === "unknown" ? 1 : b === "unknown" ? -1 : a.localeCompare(b)), [open]);
  const currentMonth = dayjs().format("YYYY-MM");
  const previous = open.filter((c) => reportMonth(c) !== "unknown" && reportMonth(c) < currentMonth).length;
  const selected = (month, statuses) => selectedFilter?.month === month && JSON.stringify(selectedFilter?.statuses || null) === JSON.stringify(statuses);
  const drill = (month, statuses, label) => onDrill({ month, statuses, label });
  const monthRows = months.map((month) => {
    const rows = open.filter((c) => reportMonth(c) === month);
    return { month, total: rows.length, label: month === "unknown" ? "Report Date Not Recorded" : dayjs(`${month}-01`).format("MMMM YYYY"), stages: stages.map((stage) => ({...stage, count: rows.filter((c) => stage.statuses.includes(c.status)).length})) };
  });
  const countButton = (row, stage) => {
    const statuses = stage?.statuses || null;
    const label = stage?.label || "All Pending";
    const count = stage ? stage.count : row.total;
    return count ? <Button type="link" className={selected(row.month, statuses) ? "is-selected" : ""} aria-pressed={selected(row.month, statuses)} aria-label={`${row.label}: ${label}, ${count} cases`} onClick={() => drill(row.month, statuses,`${row.label} · ${label}`)}>{count.toLocaleString()}</Button> : <span className="pending-zero">—</span>;
  };
  return <details className="claims-overview surface" aria-label="Pending claims overview">
    <summary className="pending-overview-head"><strong>Pending by Report Month</strong><span className="pending-head-total"><b>{open.length.toLocaleString()}</b> pending</span></summary>
    <div className="pending-totals"><button onClick={() => onDrill({statuses:null,label:"All Pending"})}>All pending: <b>{open.length.toLocaleString()}</b></button><span aria-hidden="true">·</span><button onClick={() => onDrill({statuses:null,beforeMonth:currentMonth,label:"Pending from Previous Months"})}>From previous months: <b>{previous.toLocaleString()}</b></button></div>
    <div className="claims-monthly-scroll"><table><thead><tr><th scope="col">Month</th>{stages.map((stage)=><th scope="col" key={stage.label}>{stage.label}</th>)}<th scope="col">Total</th></tr></thead><tbody>
      {monthRows.map((row)=><tr key={row.month}><th scope="row">{row.label}</th>{row.stages.map((stage)=><td key={stage.label}>{countButton(row,stage)}</td>)}<td className="pending-total">{countButton(row)}</td></tr>)}
    </tbody></table></div>
    <div className="pending-mobile-months">{monthRows.map((row)=><details key={row.month}><summary><span>{row.label}</span><strong>{row.total} pending</strong></summary><div className="pending-mobile-stages">{row.stages.filter((stage)=>stage.count).map((stage)=><div key={stage.label}><span>{stage.label}</span>{countButton(row,stage)}</div>)}<div><strong>All pending</strong>{countButton(row)}</div></div></details>)}</div>
    {!months.length && <p className="pending-empty">No pending cases.</p>}
  </details>;
}
