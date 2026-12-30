import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorMessage, fieldErrors } from "../api/client";
import type { Building } from "../api/types";
import Alert from "../components/Alert";
import FormField from "../components/FormField";

function BuildingRow({ building, onChanged, onError }: { building: Building; onChanged(message: string): void; onError(message: string): void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: building.name, address: building.address });

  async function patch(body: object, message: string) {
    onError("");
    try {
      await api.patch(`/buildings/${building.id}`, body);
      setEditing(false);
      onChanged(message);
    } catch (e) {
      onError(errorMessage(e));
    }
  }

  if (editing) {
    return (
      <tr>
        <td><input aria-label={`Name of ${building.name}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></td>
        <td><input aria-label={`Address of ${building.name}`} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></td>
        <td />
        <td className="row">
          <button className="small" disabled={!form.name.trim()} onClick={() => patch(form, `Saved ${form.name}.`)}>Save</button>
          <button className="secondary small" onClick={() => { setEditing(false); setForm({ name: building.name, address: building.address }); }}>Cancel</button>
        </td>
      </tr>
    );
  }
  return (
    <tr style={building.isActive ? undefined : { opacity: 0.6 }}>
      <td>{building.name}</td>
      <td>{building.address || <span className="muted">-</span>}</td>
      <td><span className={`badge ${building.isActive ? "ok" : ""}`}>{building.isActive ? "Active" : "Inactive"}</span></td>
      <td className="row">
        <button className="secondary small" onClick={() => setEditing(true)}>Edit</button>
        <button className={`small ${building.isActive ? "danger" : "secondary"}`} onClick={() => patch({ isActive: !building.isActive }, `${building.name} ${building.isActive ? "deactivated" : "activated"}.`)}>
          {building.isActive ? "Deactivate" : "Activate"}
        </button>
      </td>
    </tr>
  );
}

export default function AdminBuildings() {
  const [buildings, setBuildings] = useState<Building[] | null>(null);
  const [form, setForm] = useState({ name: "", address: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    api.get<Building[]>("/buildings", { params: { includeInactive: true } }).then(({ data }) => setBuildings(data)).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setErrors({}); setError(""); setNotice("");
    try {
      await api.post("/buildings", { name: form.name, address: form.address });
      setForm({ name: "", address: "" });
      setNotice(`Added ${form.name}.`);
      load();
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
    }
  }

  return (
    <div style={{ maxWidth: 820 }}>
      <h1>Buildings</h1>
      <p className="muted">Buildings are never deleted, only deactivated, so old tickets keep their location.</p>
      <Alert kind="success">{notice}</Alert>
      <Alert>{error}</Alert>
      <form className="card" onSubmit={create}>
        <div className="grid2">
          <FormField label="Name" name="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} />
          <FormField label="Address" name="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} error={errors.address} />
        </div>
        <button type="submit" disabled={!form.name.trim()}>Add building</button>
      </form>
      <table>
        <thead><tr><th>Name</th><th>Address</th><th>Status</th><th /></tr></thead>
        <tbody>
          {buildings?.map((b) => <BuildingRow key={`${b.id}-${b.name}-${b.address}-${b.isActive}`} building={b} onError={setError} onChanged={(m) => { setNotice(m); load(); }} />)}
          {buildings && buildings.length === 0 && <tr><td colSpan={4} className="muted">No buildings yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
