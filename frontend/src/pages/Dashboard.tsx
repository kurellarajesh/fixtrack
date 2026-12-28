import { useEffect, useState } from "react";
import { api, errorMessage } from "../api/client";
import { PRIORITIES, STATUSES, type DashboardSummary } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import { PRIORITY_LABELS, STATUS_LABELS } from "../utils/format";

function Stat({ value, label, alert = false }: { value: number | string; label: string; alert?: boolean }) {
  return (
    <div className={`stat ${alert && Number(value) > 0 ? "alert-stat" : ""}`}>
      <div className="n">{value}</div>
      <div className="l">{label}</div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<DashboardSummary>("/dashboard").then(({ data }) => setData(data)).catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="muted">Loading dashboard...</p>;

  const mine = data.scope === "MINE";
  const maxPerDay = Math.max(1, ...data.createdPerDay.map((d) => d.count));
  const { totals, sla } = data;

  return (
    <div>
      <h1>{mine ? `Your tickets, ${user?.firstName}` : "Facility overview"}</h1>

      <div className="stats">
        <Stat value={totals.open} label="Open tickets" />
        {!mine && <Stat value={totals.unassigned} label="Waiting for assignment" />}
        <Stat value={totals.overdue} label="Overdue" alert />
        <Stat value={totals.escalated} label="Escalated" alert />
        <Stat value={totals.awaitingConfirmation} label="Awaiting confirmation" />
      </div>

      <div className="grid2">
        <div>
          <h2>By status</h2>
          <table>
            <tbody>
              {STATUSES.map((s) => <tr key={s}><td>{STATUS_LABELS[s]}</td><td className="num">{data.byStatus[s]}</td></tr>)}
            </tbody>
          </table>
        </div>
        <div>
          <h2>Open tickets by priority</h2>
          <table>
            <tbody>
              {[...PRIORITIES].reverse().map((p) => <tr key={p}><td>{PRIORITY_LABELS[p]}</td><td className="num">{data.byPriority[p]}</td></tr>)}
            </tbody>
          </table>
          <h2>Service levels (last 30 days)</h2>
          {sla.resolvedLast30Days === 0 ? (
            <p className="muted">No tickets were resolved in the last 30 days.</p>
          ) : (
            <table>
              <tbody>
                <tr><td>Resolved on time</td><td className="num">{sla.compliancePercent}%</td></tr>
                <tr><td>Average time to resolve</td><td className="num">{sla.avgResolutionHours} h</td></tr>
                <tr><td>Tickets resolved</td><td className="num">{sla.resolvedLast30Days}</td></tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      <h2>Tickets reported in the last 7 days</h2>
      <div className="card" aria-label="Tickets per day">
        {data.createdPerDay.map((d) => (
          <div key={d.date} className="row" style={{ marginBottom: ".3rem" }}>
            <span className="muted" style={{ width: 90 }}>{d.date.slice(5)}</span>
            <div className="bar" style={{ flex: 1 }}><span style={{ width: `${(d.count / maxPerDay) * 100}%` }} /></div>
            <span style={{ width: 24, textAlign: "right" }}>{d.count}</span>
          </div>
        ))}
      </div>

      {!mine && (
        <div className="grid2">
          <div>
            <h2>Busiest buildings</h2>
            {data.topBuildings.length === 0 ? <p className="muted">No open tickets.</p> : (
              <table><tbody>{data.topBuildings.map((b) => <tr key={b.name}><td>{b.name}</td><td className="num">{b.openTickets}</td></tr>)}</tbody></table>
            )}
          </div>
          <div>
            <h2>Technician workload</h2>
            {data.technicianWorkload.length === 0 ? <p className="muted">No technicians yet.</p> : (
              <table>
                <thead><tr><th>Technician</th><th className="num">Open</th><th className="num">Workload</th></tr></thead>
                <tbody>{data.technicianWorkload.map((t) => <tr key={t.technician.id}><td>{t.technician.name}</td><td className="num">{t.openTickets}</td><td className="num">{t.workload}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
