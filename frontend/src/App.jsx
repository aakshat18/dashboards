import { useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import { Activity, CalendarDays, Check, ChevronDown, CircleHelp, Clock3, LayoutDashboard, LogOut, Menu, Plus, Search, Settings, ShieldCheck, Stethoscope, Users, X } from "lucide-react";
import api from "./api";

const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value || 0);
const initials = (value = "") => value.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const today = () => new Date().toISOString().slice(0, 10);

function App() {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("careflow_user")); } catch { return null; }
  });
  const [toast, setToast] = useState("");
  const [socketVersion, setSocketVersion] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return undefined;
    const socket = io(import.meta.env.VITE_SOCKET_URL || "http://localhost:5000", { auth: { token: localStorage.getItem("careflow_token") } });
    socket.on("appointment:updated", () => setSocketVersion((value) => value + 1));
    socket.on("queue:updated", () => setSocketVersion((value) => value + 1));
    return () => socket.disconnect();
  }, [user]);

  const notify = (message) => { setToast(message); window.setTimeout(() => setToast(""), 3200); };
  const signOut = () => {
    localStorage.removeItem("careflow_token");
    localStorage.removeItem("careflow_user");
    setUser(null);
    navigate("/login");
  };
  const authenticate = (payload) => {
    localStorage.setItem("careflow_token", payload.token);
    localStorage.setItem("careflow_user", JSON.stringify(payload.user));
    setUser(payload.user);
    navigate(payload.user.role === "admin" ? "/admin" : "/doctor");
  };

  return <>
    <Routes>
      <Route path="/login" element={user ? <Navigate to={user.role === "admin" ? "/admin" : "/doctor"} replace /> : <Login onLogin={authenticate} />} />
      <Route path="/" element={<Navigate to={user ? (user.role === "admin" ? "/admin" : "/doctor") : "/login"} replace />} />
      <Route path="/admin/*" element={user?.role === "admin" ? <Dashboard user={user} onLogout={signOut} notify={notify} refreshKey={socketVersion} /> : <Navigate to="/login" replace />} />
      <Route path="/doctor/*" element={user?.role === "doctor" ? <Dashboard user={user} onLogout={signOut} notify={notify} refreshKey={socketVersion} /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    {toast && <div className="toast"><Check size={17} />{toast}</div>}
  </>;
}

function Login({ onLogin }) {
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try { onLogin((await api.post("/auth/login", form)).data); }
    catch (err) { setError(err.response?.data?.message || "Unable to sign in. Check your connection and try again."); }
    finally { setBusy(false); }
  };
  return <main className="login-page">
    <section className="login-visual">
      <div className="brand light"><div className="brand-mark"><Activity size={21} /></div><span>careflow</span></div>
      <div className="visual-copy"><span className="eyebrow">CLINIC OPERATIONS, REIMAGINED</span><h1>Better care starts with a smoother day.</h1><p>One calm, connected workspace for your team and every patient in your care.</p></div>
      <div className="visual-foot"><div className="avatar-stack"><i>JM</i><i>AL</i><i>RK</i></div><span>Trusted by care teams who put people first</span></div>
      <div className="visual-orb orb-one" /><div className="visual-orb orb-two" />
    </section>
    <section className="login-form-wrap">
      <form className="login-form" onSubmit={submit}>
        <div className="mobile-brand brand"><div className="brand-mark"><Activity size={21} /></div><span>careflow</span></div>
        <span className="eyebrow">WELCOME BACK</span><h2>Sign in to your workspace</h2><p className="muted">Enter your credentials to continue.</p>
        <label>Email address<input type="email" placeholder="you@clinic.com" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label>Password<input type="password" placeholder="Enter your password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        {error && <div className="error-box">{error}</div>}
        <button className="button primary full" disabled={busy}>{busy ? "Signing in..." : "Sign in"}<span>→</span></button>
        <div className="secure-note"><ShieldCheck size={15} />Secure, encrypted access for your clinic team</div>
      </form>
    </section>
  </main>;
}

function Dashboard({ user, onLogout, notify, refreshKey }) {
  const isAdmin = user.role === "admin";
  const [page, setPage] = useState(isAdmin ? "Overview" : "My day");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [data, setData] = useState({ summary: {}, doctors: [], appointments: [], slots: [], leaves: [] });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState("");
  const [selected, setSelected] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [profile, setProfile] = useState(user);
  const links = isAdmin ? [
    { name: "Overview", icon: LayoutDashboard }, { name: "Appointments", icon: CalendarDays }, { name: "Doctors", icon: Stethoscope }, { name: "Schedule", icon: Clock3 }, { name: "Leave requests", icon: Users },
  ] : [
    { name: "My day", icon: LayoutDashboard }, { name: "Appointments", icon: CalendarDays }, { name: "Queue", icon: Users }, { name: "My schedule", icon: Clock3 }, { name: "My leave", icon: ShieldCheck },
  ];

  const load = async () => {
    setLoading(true);
    try {
      const endpoints = isAdmin
        ? ["/dashboard/admin", "/doctors", "/appointments", "/slots", "/leaves"]
        : ["/dashboard/doctor", null, "/appointments", "/slots", "/leaves"];
      const responses = await Promise.all(endpoints.map((path) => path ? api.get(path) : Promise.resolve({ data: [] })));
      setData({ summary: responses[0].data, doctors: responses[1].data, appointments: responses[2].data, slots: responses[3].data, leaves: responses[4].data });
    } catch (err) { notify(err.response?.data?.message || "Unable to load clinic data."); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [isAdmin, refreshKey]);

  const updateAppointment = async (id, status) => {
    setBusyId(id);
    try { await api.patch(`/appointments/${id}/status`, { status }); notify(`Appointment marked ${status.replace("-", " ")}.`); load(); }
    catch (err) { notify(err.response?.data?.message || "Could not update appointment."); }
    finally { setBusyId(""); }
  };
  const decideLeave = async (id, status) => {
    try { await api.patch(`/leaves/${id}`, { status }); notify(`Leave request ${status}.`); load(); }
    catch (err) { notify(err.response?.data?.message || "Could not update leave request."); }
  };
  const filteredAppointments = useMemo(() => data.appointments.filter((item) => `${item.patientName} ${item.doctor?.name || ""} ${item.reason || ""}`.toLowerCase().includes(search.toLowerCase())), [data.appointments, search]);
  const filteredDoctors = useMemo(() => data.doctors.filter((item) => `${item.name} ${item.specialty} ${item.email}`.toLowerCase().includes(search.toLowerCase())), [data.doctors, search]);
  const title = page === "Overview" ? "Good morning" : page === "My day" ? "Your day at a glance" : page;

  const changePage = (next) => { setPage(next); setSidebarOpen(false); setSearch(""); };
  const content = () => {
    if (page === "Overview" || page === "My day") return <Overview isAdmin={isAdmin} summary={data.summary} appointments={data.appointments} loading={loading} onNavigate={changePage} onStatus={updateAppointment} busyId={busyId} />;
    if (page === "Appointments" || page === "Queue") return <Appointments appointments={filteredAppointments} search={search} setSearch={setSearch} isAdmin={isAdmin} loading={loading} onStatus={updateAppointment} busyId={busyId} onCreate={() => setModal("appointment")} />;
    if (page === "Doctors") return <Doctors doctors={filteredDoctors} loading={loading} search={search} setSearch={setSearch} onCreate={() => { setSelected(null); setModal("doctor"); }} onEdit={(doctor) => { setSelected(doctor); setModal("doctor"); }} onToggle={async (doctor) => {
      try { await api.patch(`/doctors/${doctor._id}`, { active: !doctor.active }); notify(`Dr. ${doctor.name} ${doctor.active ? "deactivated" : "activated"}.`); load(); }
      catch (err) { notify(err.response?.data?.message || "Could not update doctor."); }
    }} />;
    if (page === "Schedule" || page === "My schedule") return <Schedule slots={data.slots} doctors={data.doctors} isAdmin={isAdmin} loading={loading} onCreate={() => setModal("slot")} onDelete={async (slot) => {
      try { await api.delete(`/slots/${slot._id}`); notify("Appointment slot removed."); load(); }
      catch (err) { notify(err.response?.data?.message || "Could not remove appointment slot."); }
    }} />;
    if (page === "Leave requests" || page === "My leave") return <Leaves leaves={data.leaves} isAdmin={isAdmin} loading={loading} onCreate={() => setModal("leave")} onDecide={decideLeave} />;
    if (page === "Profile") return <Profile profile={profile} onSave={async (form) => {
      try { const result = await api.patch("/auth/profile", form); setProfile(result.data); localStorage.setItem("careflow_user", JSON.stringify(result.data)); notify("Profile updated."); }
      catch (err) { notify(err.response?.data?.message || "Could not save your profile."); }
    }} />;
    if (page === "Help & support") return <Support isAdmin={isAdmin} />;
    return <Overview isAdmin={isAdmin} summary={data.summary} appointments={data.appointments} loading={loading} onNavigate={changePage} onStatus={updateAppointment} busyId={busyId} />;
  };

  return <div className="app-shell">
    {sidebarOpen && <button className="mobile-scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
    <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Activity size={20} /></div><span>careflow</span><span className="brand-dot" /></div>
      <div className="workspace-label">WORKSPACE</div>
      <div className="workspace-switch"><div className="workspace-avatar">N</div><div><strong>Northstar Clinic</strong><small>{isAdmin ? "Administration" : "Care team"}</small></div><ChevronDown size={15} /></div>
      <div className="nav-label">MENU</div>
      <nav className="side-nav">{links.map(({ name, icon: Icon }) => <button key={name} className={page === name ? "active" : ""} onClick={() => changePage(name)}><Icon size={18} /><span>{name}</span>{name === "Leave requests" && data.leaves.filter((item) => item.status === "pending").length > 0 && <b className="nav-badge">{data.leaves.filter((item) => item.status === "pending").length}</b>}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className={page === "Profile" ? "active" : ""} onClick={() => changePage("Profile")}><Settings size={18} />My profile</button>
        <button className={page === "Help & support" ? "active" : ""} onClick={() => changePage("Help & support")}><CircleHelp size={18} />Help & support</button>
        <div className="sidebar-user"><div className="avatar avatar-indigo">{initials(user.name)}</div><div className="user-copy"><strong>{user.name}</strong><small>{isAdmin ? "Clinic administrator" : user.specialty || "Doctor"}</small></div><button className="logout-icon" title="Sign out" onClick={onLogout}><LogOut size={17} /></button></div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="icon-btn menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={20} /></button><div className="breadcrumbs">Careflow <span>/</span> <b>{page}</b></div><div className="topbar-right"><span className="today-label"><span className="live-dot" />Clinic is open</span><button className="avatar avatar-indigo top-avatar" title="My profile" onClick={() => changePage("Profile")}>{initials(user.name)}</button></div></header>
      <div className="page-content"><div className="page-heading"><div><div className="eyebrow">TUESDAY, {new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }).toUpperCase()}</div><h1>{title}{(page === "Overview" || page === "My day") && <span className="wave">✦</span>}</h1><p>{page === "Overview" ? "Here’s what’s happening across your clinic today." : page === "My day" ? `A clear view of your schedule, ${user.name.split(" ")[0]}.` : `Manage your clinic's ${page.toLowerCase()} in one place.`}</p></div>{isAdmin && page === "Doctors" && <button className="button primary" onClick={() => { setSelected(null); setModal("doctor"); }}><Plus size={17} />Add doctor</button>}{isAdmin && page === "Appointments" && <button className="button primary" onClick={() => setModal("appointment")}><Plus size={17} />New appointment</button>}{isAdmin && page === "Schedule" && <button className="button primary" onClick={() => setModal("slot")}><Plus size={17} />Create slot</button>}{!isAdmin && page === "My leave" && <button className="button primary" onClick={() => setModal("leave")}><Plus size={17} />Request leave</button>}</div>{content()}</div>
    </main>
    {modal && <Modal type={modal} selected={selected} doctors={data.doctors} onClose={() => setModal("")} onSuccess={(message) => { setModal(""); notify(message); load(); }} />}
  </div>;
}

function Overview({ isAdmin, summary, appointments, loading, onNavigate, onStatus, busyId }) {
  const todayAppointments = appointments.filter((item) => item.appointmentDate?.slice(0, 10) === today());
  const shown = (isAdmin ? appointments : todayAppointments).slice(0, 5);
  const values = isAdmin ? [
    { label: "Appointments today", value: summary.todayAppointments ?? todayAppointments.length, change: "Across all doctors", icon: CalendarDays, color: "blue" },
    { label: "Active doctors", value: summary.activeDoctors ?? "—", change: "Ready to care", icon: Stethoscope, color: "green" },
    { label: "Patients in queue", value: summary.waitingPatients ?? appointments.filter((x) => x.status === "waiting").length, change: "Live queue status", icon: Users, color: "amber" },
    { label: "Completed this month", value: summary.monthCompleted ?? "—", change: "Care delivered", icon: Check, color: "violet" },
  ] : [
    { label: "Today's appointments", value: summary.todayAppointments ?? todayAppointments.length, change: "On your schedule", icon: CalendarDays, color: "blue" },
    { label: "Patients waiting", value: summary.waitingPatients ?? todayAppointments.filter((x) => x.status === "waiting").length, change: "In your queue", icon: Users, color: "amber" },
    { label: "Completed today", value: summary.completedToday ?? todayAppointments.filter((x) => x.status === "completed").length, change: "Great work today", icon: Check, color: "green" },
    { label: "Next appointment", value: todayAppointments.find((x) => ["waiting", "confirmed", "in-progress"].includes(x.status))?.slot?.startTime || "—", change: "Coming up", icon: Clock3, color: "violet" },
  ];
  return <>
    <div className="stats-grid">{values.map(({ label, value, change, icon: Icon, color }) => <article className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={19} /></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-change">{change}</div></article>)}</div>
    <div className="content-grid">
      <section className="panel appointments-panel"><div className="panel-heading"><div><h2>{isAdmin ? "Recent appointments" : "Your appointments"}</h2><p>{isAdmin ? "A live view of today's clinic activity." : "Your upcoming patients for today."}</p></div><button className="text-button" onClick={() => onNavigate("Appointments")}>View all <span>→</span></button></div>
        {loading ? <Loading /> : <AppointmentTable appointments={shown} isAdmin={isAdmin} compact onStatus={onStatus} busyId={busyId} />}
      </section>
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>{isAdmin ? "Clinic pulse" : "Queue overview"}</h2><p>Appointment status at a glance</p></div><span className="live-pill"><i />LIVE</span></div>
        <div className="queue-summary"><div className="queue-total">{appointments.length}<span> total</span></div><div className="queue-bar">{["waiting", "in-progress", "completed"].map((status) => <i key={status} className={status} style={{ width: `${appointments.length ? Math.max(appointments.filter((a) => a.status === status).length / appointments.length * 100, appointments.some((a) => a.status === status) ? 4 : 0) : 0}%` }} />)}</div></div>
        <div className="queue-legend">{[["waiting", "Waiting"], ["in-progress", "In consultation"], ["completed", "Completed"]].map(([key, label]) => <div key={key}><i className={`legend-dot ${key}`} /><span>{label}</span><b>{appointments.filter((a) => a.status === key).length}</b></div>)}</div>
        <button className="soft-action" onClick={() => onNavigate(isAdmin ? "Appointments" : "Queue")}>Open queue <span>→</span></button>
      </section>
    </div>
  </>;
}

function Appointments({ appointments, search, setSearch, isAdmin, loading, onStatus, busyId, onCreate }) {
  return <section className="panel table-panel"><div className="table-toolbar"><div><h2>{isAdmin ? "All appointments" : "Patient appointments"}</h2><p>{appointments.length} appointments found</p></div><div className="toolbar-actions"><div className="search-box"><Search size={16} /><input placeholder="Search patients..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>{isAdmin && <button className="button primary small-button" onClick={onCreate}><Plus size={16} />New</button>}</div></div>{loading ? <Loading /> : <AppointmentTable appointments={appointments} isAdmin={isAdmin} onStatus={onStatus} busyId={busyId} />}</section>;
}

function AppointmentTable({ appointments, isAdmin, compact = false, onStatus, busyId }) {
  return <div className="table-wrap"><table><thead><tr><th>Patient</th>{isAdmin && <th>Doctor</th>}<th>Date & time</th><th>Reason</th><th>Status</th><th>{compact ? "" : "Queue"}</th></tr></thead><tbody>
    {appointments.length ? appointments.map((item, index) => <tr key={item._id}><td><div className="patient-cell"><div className={`avatar avatar-${["peach", "mint", "blue", "rose"][index % 4]}`}>{initials(item.patientName)}</div><div><strong>{item.patientName}</strong><small>{item.patientEmail || "Patient"}</small></div></div></td>{isAdmin && <td><div className="doctor-mini"><span className="mini-avatar">{initials(item.doctor?.name || "?")}</span>{item.doctor?.name || "Unassigned"}</div></td>}<td><strong>{new Date(`${item.appointmentDate?.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</strong><small className="table-sub">{item.slot?.startTime || "—"}</small></td><td>{item.reason || "General consultation"}</td><td><span className={`status status-${item.status}`}>{item.status?.replace("-", " ")}</span></td><td>{["waiting", "confirmed", "in-progress"].includes(item.status) && <select className="status-select" value={item.status} disabled={busyId === item._id} onChange={(event) => onStatus(item._id, event.target.value)} aria-label={`Update status for ${item.patientName}`}><option value={item.status}>{item.status === "waiting" ? "Update" : item.status.replace("-", " ")}</option><option value="in-progress">In consultation</option><option value="completed">Completed</option><option value="no-show">No-show</option></select>}</td></tr>) : <tr><td colSpan={6}><Empty title="No appointments yet" detail="New appointments will appear here." /></td></tr>}
  </tbody></table></div>;
}

function Doctors({ doctors, loading, search, setSearch, onCreate, onEdit, onToggle }) {
  return <section className="panel table-panel"><div className="table-toolbar"><div><h2>Your care team</h2><p>{doctors.length} doctors in your clinic</p></div><div className="toolbar-actions"><div className="search-box"><Search size={16} /><input placeholder="Search doctors..." value={search} onChange={(e) => setSearch(e.target.value)} /></div><button className="button primary small-button" onClick={onCreate}><Plus size={16} />Add doctor</button></div></div>{loading ? <Loading /> : <div className="table-wrap"><table><thead><tr><th>Doctor</th><th>Specialty</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead><tbody>{doctors.length ? doctors.map((doctor, index) => <tr key={doctor._id}><td><div className="patient-cell"><div className={`avatar avatar-${["lavender", "mint", "blue", "peach"][index % 4]}`}>{initials(doctor.name)}</div><div><strong>{doctor.name}</strong><small>{doctor.phone || "Care team member"}</small></div></div></td><td>{doctor.specialty}</td><td>{doctor.email}</td><td><span className={`status status-${doctor.active ? "active" : "inactive"}`}>{doctor.active ? "Active" : "Inactive"}</span></td><td><div className="row-actions"><button className="inline-action" onClick={() => onEdit(doctor)}>Edit</button><button className="inline-action muted-action" onClick={() => onToggle(doctor)}>{doctor.active ? "Deactivate" : "Activate"}</button></div></td></tr>) : <tr><td colSpan="5"><Empty title="No doctors found" detail="Add a doctor to start building your care team." /></td></tr>}</tbody></table></div>}</section>;
}

function Schedule({ slots, doctors, isAdmin, loading, onCreate, onDelete }) {
  const dateSlots = slots.filter((slot) => slot.date?.slice(0, 10) >= today());
  return <section className="panel table-panel"><div className="table-toolbar"><div><h2>{isAdmin ? "Appointment slots" : "Upcoming schedule"}</h2><p>Manage availability and appointment times</p></div>{isAdmin && <button className="button primary small-button" onClick={onCreate}><Plus size={16} />Create slot</button>}</div>{loading ? <Loading /> : <div className="table-wrap"><table><thead><tr><th>Date</th>{isAdmin && <th>Doctor</th>}<th>Time</th><th>Capacity</th><th>Booked</th><th>Status</th>{isAdmin && <th>Actions</th>}</tr></thead><tbody>{dateSlots.length ? dateSlots.map((slot) => <tr key={slot._id}><td><strong>{new Date(`${slot.date?.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</strong></td>{isAdmin && <td>{doctors.find((d) => d._id === (slot.doctor?._id || slot.doctor))?.name || slot.doctor?.name || "Doctor"}</td>}<td>{slot.startTime} – {slot.endTime}</td><td>{slot.capacity}</td><td>{slot.bookedCount || 0}</td><td><span className={`status status-${slot.bookedCount >= slot.capacity ? "inactive" : "active"}`}>{slot.bookedCount >= slot.capacity ? "Full" : "Available"}</span></td>{isAdmin && <td><button className="inline-action reject-action" onClick={() => onDelete(slot)}>Remove</button></td>}</tr>) : <tr><td colSpan={isAdmin ? 7 : 6}><Empty title="No upcoming slots" detail="Create appointment slots to make availability visible." /></td></tr>}</tbody></table></div>}</section>;
}

function Leaves({ leaves, isAdmin, loading, onCreate, onDecide }) {
  return <section className="panel table-panel"><div className="table-toolbar"><div><h2>{isAdmin ? "Doctor leave requests" : "Your leave requests"}</h2><p>Review and track time away from the clinic</p></div>{!isAdmin && <button className="button primary small-button" onClick={onCreate}><Plus size={16} />Request leave</button>}</div>{loading ? <Loading /> : <div className="table-wrap"><table><thead><tr>{isAdmin && <th>Doctor</th>}<th>Dates</th><th>Reason</th><th>Requested</th><th>Status</th>{isAdmin && <th>Decision</th>}</tr></thead><tbody>{leaves.length ? leaves.map((leave) => <tr key={leave._id}>{isAdmin && <td>{leave.doctor?.name || "Doctor"}</td>}<td><strong>{new Date(`${leave.startDate?.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</strong> – {new Date(`${leave.endDate?.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td><td>{leave.reason}</td><td>{new Date(leave.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td><td><span className={`status status-${leave.status}`}>{leave.status}</span></td>{isAdmin && <td>{leave.status === "pending" ? <div className="row-actions"><button className="inline-action" onClick={() => onDecide(leave._id, "approved")}>Approve</button><button className="inline-action reject-action" onClick={() => onDecide(leave._id, "rejected")}>Reject</button></div> : "—"}</td>}</tr>) : <tr><td colSpan={isAdmin ? 6 : 4}><Empty title="No leave requests" detail={isAdmin ? "New requests from doctors will appear here." : "You haven't requested any time away."} /></td></tr>}</tbody></table></div>}</section>;
}

function Profile({ profile, onSave }) {
  const [form, setForm] = useState({ name: profile.name || "", phone: profile.phone || "", specialty: profile.specialty || "" });
  return <section className="panel profile-panel"><div className="profile-header"><div className="avatar avatar-indigo profile-avatar">{initials(profile.name)}</div><div><h2>{profile.name}</h2><p>{profile.email} · {profile.role}</p></div></div><form onSubmit={(e) => { e.preventDefault(); onSave(form); }} className="modal-form profile-form"><label>Full name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>{profile.role === "doctor" && <label>Specialty<input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} /></label>}<button className="button primary">Save changes</button></form></section>;
}

function Support({ isAdmin }) {
  return <section className="support-grid">
    <article className="panel support-card"><div className="stat-icon blue"><CalendarDays size={19} /></div><h2>Managing your day</h2><p>Use Appointments to find patients and update their queue status. The dashboard refreshes automatically when another team member makes a change.</p></article>
    <article className="panel support-card"><div className="stat-icon green"><ShieldCheck size={19} /></div><h2>{isAdmin ? "Clinic administration" : "Your account"}</h2><p>{isAdmin ? "Create doctor accounts, set appointment availability, and review leave requests from the sidebar. Use your profile to update your contact details." : "Your dashboard only shows appointments and leave requests assigned to your account. Contact your clinic administrator if you need account assistance."}</p></article>
    <article className="panel support-card"><div className="stat-icon amber"><CircleHelp size={19} /></div><h2>Need more help?</h2><p>Please contact your clinic administrator for access, scheduling, or account support.</p></article>
  </section>;
}

function Modal({ type, selected, doctors, onClose, onSuccess }) {
  const initial = type === "doctor"
    ? { name: selected?.name || "", email: selected?.email || "", specialty: selected?.specialty || "", phone: selected?.phone || "", password: "" }
    : type === "appointment" ? { patientName: "", patientEmail: "", doctor: "", date: today(), slot: "", reason: "" }
    : type === "slot" ? { doctor: "", date: today(), startTime: "09:00", endTime: "09:30", capacity: "1" }
    : { startDate: today(), endDate: today(), reason: "" };
  const [form, setForm] = useState(initial);
  const [slots, setSlots] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (type !== "appointment" || !form.doctor) return;
    api.get("/slots", { params: { doctor: form.doctor, date: form.date, available: true } }).then(({ data }) => setSlots(data)).catch((err) => setError(err.response?.data?.message || "Unable to load available slots."));
  }, [type, form.doctor, form.date]);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value, ...(key === "doctor" && type === "appointment" ? { slot: "" } : {}) }));
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (type === "doctor") {
        if (selected) { const { password, ...details } = form; await api.patch(`/doctors/${selected._id}`, details); }
        else await api.post("/doctors", form);
      }
      if (type === "slot") await api.post("/slots", { ...form, capacity: Number(form.capacity) });
      if (type === "appointment") await api.post("/appointments", form);
      if (type === "leave") await api.post("/leaves", form);
      onSuccess(type === "doctor" ? selected ? "Doctor profile updated." : "Doctor account created." : type === "slot" ? "Appointment slot created." : type === "appointment" ? "Appointment booked." : "Leave request submitted.");
    } catch (err) { setError(err.response?.data?.message || "Unable to save. Please review the details and try again."); }
    finally { setBusy(false); }
  };
  const title = type === "doctor" ? selected ? "Edit doctor" : "Add a doctor" : type === "slot" ? "Create appointment slot" : type === "appointment" ? "Book an appointment" : "Request leave";
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div><span className="eyebrow">CLINIC MANAGEMENT</span><h2 id="modal-title">{title}</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button></div><form className="modal-form" onSubmit={submit}>
    {type === "doctor" && <><label>Full name<input required placeholder="Dr. Alex Morgan" value={form.name} onChange={(e) => update("name", e.target.value)} /></label><label>Email address<input type="email" required placeholder="doctor@clinic.com" value={form.email} onChange={(e) => update("email", e.target.value)} /></label><div className="form-row"><label>Specialty<input required placeholder="Cardiology" value={form.specialty} onChange={(e) => update("specialty", e.target.value)} /></label><label>Phone<input placeholder="+1 (555) 000-0000" value={form.phone} onChange={(e) => update("phone", e.target.value)} /></label></div>{!selected && <label>Temporary password<input type="password" minLength="8" required placeholder="At least 8 characters" value={form.password} onChange={(e) => update("password", e.target.value)} /><small className="field-note">Share this securely with the doctor. They can sign in to their dashboard.</small></label>}</>}
    {type === "slot" && <><label>Doctor<select required value={form.doctor} onChange={(e) => update("doctor", e.target.value)}><option value="">Select doctor</option>{doctors.filter((d) => d.active).map((d) => <option key={d._id} value={d._id}>{d.name} · {d.specialty}</option>)}</select></label><div className="form-row"><label>Date<input type="date" min={today()} required value={form.date} onChange={(e) => update("date", e.target.value)} /></label><label>Capacity<input type="number" min="1" max="50" required value={form.capacity} onChange={(e) => update("capacity", e.target.value)} /></label></div><div className="form-row"><label>Start time<input type="time" required value={form.startTime} onChange={(e) => update("startTime", e.target.value)} /></label><label>End time<input type="time" required value={form.endTime} onChange={(e) => update("endTime", e.target.value)} /></label></div></>}
    {type === "appointment" && <><label>Patient name<input required placeholder="Patient full name" value={form.patientName} onChange={(e) => update("patientName", e.target.value)} /></label><label>Patient email<input type="email" placeholder="patient@email.com" value={form.patientEmail} onChange={(e) => update("patientEmail", e.target.value)} /></label><div className="form-row"><label>Doctor<select required value={form.doctor} onChange={(e) => update("doctor", e.target.value)}><option value="">Select doctor</option>{doctors.filter((d) => d.active).map((d) => <option key={d._id} value={d._id}>{d.name} · {d.specialty}</option>)}</select></label><label>Date<input type="date" min={today()} required value={form.date} onChange={(e) => update("date", e.target.value)} /></label></div><label>Available slot<select required value={form.slot} onChange={(e) => update("slot", e.target.value)} disabled={!form.doctor}><option value="">{form.doctor ? slots.length ? "Select an available slot" : "No available slots on this date" : "Choose a doctor first"}</option>{slots.map((slot) => <option key={slot._id} value={slot._id}>{slot.startTime} – {slot.endTime}</option>)}</select></label><label>Reason for visit<input placeholder="e.g. Annual checkup" value={form.reason} onChange={(e) => update("reason", e.target.value)} /></label></>}
    {type === "leave" && <><div className="form-row"><label>Start date<input type="date" min={today()} required value={form.startDate} onChange={(e) => update("startDate", e.target.value)} /></label><label>End date<input type="date" min={form.startDate} required value={form.endDate} onChange={(e) => update("endDate", e.target.value)} /></label></div><label>Reason<textarea rows="3" required placeholder="Share a brief reason for your request" value={form.reason} onChange={(e) => update("reason", e.target.value)} /></label></>}
    {error && <div className="error-box">{error}</div>}<div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={busy}>{busy ? "Saving..." : type === "appointment" ? "Book appointment" : type === "leave" ? "Submit request" : type === "slot" ? "Create slot" : selected ? "Save changes" : "Create account"}</button></div>
  </form></section></div>;
}

function Loading() { return <div className="loading-state"><span className="spinner" />Loading clinic data...</div>; }
function Empty({ title, detail }) { return <div className="empty-state"><div className="empty-icon"><CalendarDays size={20} /></div><strong>{title}</strong><span>{detail}</span></div>; }

export default App;
