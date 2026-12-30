import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { ProtectedRoute, RoleRoute } from "./auth/ProtectedRoute";
import Layout, { ShellRoute } from "./components/Layout";
import About from "./pages/About";
import AdminBuildings from "./pages/AdminBuildings";
import AdminUsers from "./pages/AdminUsers";
import Dashboard from "./pages/Dashboard";
import ForgotPassword from "./pages/ForgotPassword";
import Login from "./pages/Login";
import Notifications from "./pages/Notifications";
import Profile from "./pages/Profile";
import Register from "./pages/Register";
import SlaPolicies from "./pages/SlaPolicies";
import TicketDetail from "./pages/TicketDetail";
import TicketNew from "./pages/TicketNew";
import Tickets from "./pages/Tickets";
import ResetPassword from "./pages/ResetPassword";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          {/* A public page that is also shown inside the app shell for signed-in users */}
          <Route element={<ShellRoute />}>
            <Route path="/about" element={<About />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/tickets" element={<Tickets />} />
              <Route path="/tickets/new" element={<TicketNew />} />
              <Route path="/tickets/:id" element={<TicketDetail />} />
              <Route element={<RoleRoute roles={["ADMIN", "MANAGER"]} />}>
                <Route path="/sla" element={<SlaPolicies />} />
              </Route>
              <Route element={<RoleRoute roles={["ADMIN"]} />}>
                <Route path="/admin/users" element={<AdminUsers />} />
                <Route path="/admin/buildings" element={<AdminBuildings />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
