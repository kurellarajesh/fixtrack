import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function About() {
  const { isAuthenticated } = useAuth();
  return (
    <div>
      <h1>About FixTrack</h1>
      <div className="card">
        <p>
          FixTrack keeps facility maintenance under control. People report problems in a building, managers assign them to
          technicians, and every ticket carries a <strong>service-level clock</strong>: a deadline to respond and a deadline to
          resolve. Tickets that miss a deadline are escalated automatically, and everything that happens is recorded in a timeline.
        </p>
      </div>

      <h2>How a ticket moves</h2>
      <div className="card">
        <ol>
          <li><strong>Submitted:</strong> someone reports a problem. It starts at medium priority; a manager reviews it.</li>
          <li><strong>Assigned:</strong> a manager picks a technician, or lets FixTrack suggest the best match by specialty and workload.</li>
          <li><strong>In progress:</strong> the technician starts. They can put it <strong>on hold</strong> (with a reason) while waiting for a part; the clock pauses.</li>
          <li><strong>Resolved:</strong> the technician records what was done. The requester confirms it is fixed, or reopens it.</li>
          <li><strong>Closed:</strong> confirmed, or closed automatically if nobody disputes the fix for 72 hours.</li>
        </ol>
      </div>

      <h2>Deadlines and escalation</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>Each priority has a response target and a resolution target, which an administrator can change.</p>
        <ul>
          <li>No one assigned in time: <strong>escalation level 1</strong>, and managers are alerted.</li>
          <li>Not resolved in time: <strong>escalation level 2</strong>, and the technician and managers are alerted.</li>
          <li>Time spent on hold does not count against the deadline.</li>
        </ul>
      </div>

      <h2>Roles</h2>
      <div className="card">
        <ul style={{ margin: 0 }}>
          <li><strong>Requester:</strong> report problems and follow your own tickets.</li>
          <li><strong>Technician:</strong> work on the tickets assigned to you.</li>
          <li><strong>Manager:</strong> assign, set priority, cancel, and see everything.</li>
          <li><strong>Admin:</strong> everything a manager can do, plus users, buildings and service targets.</li>
        </ul>
      </div>
      <p>{isAuthenticated ? <Link to="/">Back to dashboard</Link> : <Link to="/login">Back to sign in</Link>}</p>
    </div>
  );
}
