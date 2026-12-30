import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../api/client";
import type { SlaPolicy } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import { PriorityBadge } from "../components/Badges";
import { formatMinutes } from "../utils/format";

function PolicyRow({ policy, editable, onSaved, onError }: { policy: SlaPolicy; editable: boolean; onSaved(message: string): void; onError(message: string): void }) {
  const [response, setResponse] = useState(String(policy.responseMinutes));
  const [resolution, setResolution] = useState(String(policy.resolutionMinutes));
  const dirty = Number(response) !== policy.responseMinutes || Number(resolution) !== policy.resolutionMinutes;

  async function save() {
    onError("");
    try {
      await api.put(`/sla-policies/${policy.priority}`, { responseMinutes: Number(response), resolutionMinutes: Number(resolution) });
      onSaved(`Saved ${policy.priority} targets.`);
    } catch (e) {
      onError(errorMessage(e));
      setResponse(String(policy.responseMinutes)); setResolution(String(policy.resolutionMinutes)); // show what is really stored
    }
  }

  return (
    <tr>
      <td><PriorityBadge priority={policy.priority} /></td>
      <td>
        {editable
          ? <><input aria-label={`${policy.priority} response minutes`} type="number" min={1} value={response} onChange={(e) => setResponse(e.target.value)} style={{ width: 100 }} /> <span className="muted">min ({formatMinutes(Number(response))})</span></>
          : formatMinutes(policy.responseMinutes)}
      </td>
      <td>
        {editable
          ? <><input aria-label={`${policy.priority} resolution minutes`} type="number" min={1} value={resolution} onChange={(e) => setResolution(e.target.value)} style={{ width: 100 }} /> <span className="muted">min ({formatMinutes(Number(resolution))})</span></>
          : formatMinutes(policy.resolutionMinutes)}
      </td>
      {editable && <td><button className="small" disabled={!dirty} onClick={save}>Save</button></td>}
    </tr>
  );
}

export default function SlaPolicies() {
  const { hasRole } = useAuth();
  const editable = hasRole("ADMIN");
  const [policies, setPolicies] = useState<SlaPolicy[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    api.get<SlaPolicy[]>("/sla-policies").then(({ data }) => setPolicies(data)).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div style={{ maxWidth: 820 }}>
      <h1>Service-level targets</h1>
      <p className="muted">
        The response target is how long a ticket may wait to be assigned; the resolution target is how long it may take to fix. Time on hold does not count.
        {editable ? " More urgent priorities can never have longer targets than calmer ones." : " Only an administrator can change these."}
      </p>
      <Alert kind="success">{notice}</Alert>
      <Alert>{error}</Alert>
      <table>
        <thead><tr><th>Priority</th><th>Respond within</th><th>Resolve within</th>{editable && <th />}</tr></thead>
        <tbody>
          {policies?.map((p) => (
            <PolicyRow key={`${p.priority}-${p.responseMinutes}-${p.resolutionMinutes}`} policy={p} editable={editable} onError={setError} onSaved={(m) => { setNotice(m); load(); }} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
