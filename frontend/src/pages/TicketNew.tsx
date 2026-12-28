import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, errorMessage, fieldErrors } from "../api/client";
import { CATEGORIES, PRIORITIES, type Building, type WorkOrder } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import FormField from "../components/FormField";
import { PRIORITY_LABELS } from "../utils/format";

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default function TicketNew() {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [form, setForm] = useState({ title: "", description: "", buildingId: "", locationDetail: "", category: "", priority: "MEDIUM" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Building[]>("/buildings").then(({ data }) => setBuildings(data)).catch((e) => setError(errorMessage(e)));
  }, []);

  const set = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({}); setError(""); setBusy(true);
    const payload: Record<string, unknown> = {
      title: form.title, description: form.description, buildingId: Number(form.buildingId),
      locationDetail: form.locationDetail, category: form.category,
    };
    // Only managers may choose a priority; for everyone else the server starts the ticket at MEDIUM.
    if (hasRole("MANAGER", "ADMIN")) payload.priority = form.priority;
    try {
      const { data } = await api.post<WorkOrder>("/work-orders", payload);
      navigate(`/tickets/${data.id}`);
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ maxWidth: 720 }}>
      <h1>Report a problem</h1>
      <Alert>{error}</Alert>
      <div className="card">
        <FormField label="What is wrong?" name="title" required value={form.title} onChange={set} error={errors.title} hint="A short summary, e.g. “Tap running in the 3rd floor kitchenette”." />
        <FormField label="Details" name="description" error={errors.description}>
          <textarea id="description" name="description" rows={4} required value={form.description} onChange={set} />
        </FormField>
        <div className="grid2">
          <FormField label="Building" name="buildingId" error={errors.buildingId}>
            <select id="buildingId" name="buildingId" required value={form.buildingId} onChange={set}>
              <option value="">Select a building</option>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </FormField>
          <FormField label="Where in the building?" name="locationDetail" value={form.locationDetail} onChange={set} error={errors.locationDetail} hint="Floor, room or area (optional)." />
          <FormField label="Category" name="category" error={errors.category}>
            <select id="category" name="category" required value={form.category} onChange={set}>
              <option value="">Select a category</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </FormField>
          {hasRole("MANAGER", "ADMIN") && (
            <FormField label="Priority" name="priority" error={errors.priority} hint="Sets the response and resolution deadlines.">
              <select id="priority" name="priority" value={form.priority} onChange={set}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
              </select>
            </FormField>
          )}
        </div>
        {!hasRole("MANAGER", "ADMIN") && <p className="muted">A manager will review the ticket and set its priority.</p>}
      </div>
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? "Submitting..." : "Submit ticket"}</button>
        <Link to="/tickets">Cancel</Link>
      </div>
    </form>
  );
}
