import { Activity, Bolt, CircleHelp, Cog, Gauge, Home, ListRestart, Logs, Network, RefreshCw, Router, Search, Settings, ShieldCheck, Wifi } from 'lucide-react'
import { Link } from 'react-router-dom'
import './matrix-connector-page.css'

export function MatrixConnectorPage() {
  return (
    <main className="matrix-connector-demo">
      <aside className="matrix-connector-demo__sidebar">
        <Link className="matrix-connector-demo__brand" to="/mikrotik-management" aria-label="MATRIX home">
          <img src="/images/matrix-logo-optimized.png" alt="MATRIX" />
          <span><b>CONNECTOR</b></span>
        </Link>
        <nav aria-label="Connector navigation">
          <button className="active" type="button"><Home size={20} /><span>Dashboard</span></button>
          <button type="button"><Search size={20} /><span>Network Discovery</span></button>
          <button type="button"><Router size={20} /><span>Router Management</span></button>
          <button type="button"><RefreshCw size={20} /><span>Synchronization</span></button>
          <button type="button"><Wifi size={20} /><span>Hotspot Management</span></button>
          <button type="button"><Logs size={20} /><span>Logs &amp; Events</span></button>
          <button type="button"><Settings size={20} /><span>Settings</span></button>
          <button type="button"><CircleHelp size={20} /><span>About</span></button>
        </nav>
        <div className="matrix-connector-demo__service">
          <span className="matrix-connector-demo__service-dot" />
          <div><b>Service Running</b><small>Preview interface</small></div>
        </div>
        <button className="matrix-connector-demo__tray" type="button"><ListRestart size={17} /> Minimize to Tray</button>
      </aside>

      <section className="matrix-connector-demo__workspace">
        <header className="matrix-connector-demo__topbar">
          <div>
            <b>MATRIX Connector</b>
            <span>Connect · Discover · Manage</span>
          </div>
          <div className="matrix-connector-demo__top-actions"><span className="matrix-connector-demo__online"><i /> Online</span><button type="button" aria-label="Settings"><Settings size={18} /></button><button type="button" aria-label="Minimize"><span className="matrix-connector-demo__window-min" /></button><button type="button" aria-label="Restore"><span className="matrix-connector-demo__window-square" /></button><button className="matrix-connector-demo__window-close" type="button" aria-label="Close">×</button></div>
        </header>

        <div className="matrix-connector-demo__content">
          <section className="matrix-connector-demo__hero">
            <div className="matrix-connector-demo__router-art"><Router size={72} strokeWidth={1.4} /></div>
            <div><h1>MATRIX Connector Dashboard</h1><p>Your MikroTik router integration agent</p></div>
            <div className="matrix-connector-demo__connected"><ShieldCheck size={38} /><span><b>Connected</b><small>to MATRIX Platform</small></span></div>
          </section>

          <section className="matrix-connector-demo__kpis">
            <article><Router size={29} /><div><span>Routers</span><b>2</b><small>Registered</small></div></article>
            <article><ShieldCheck size={29} /><div><span>Online</span><b>2</b><small>100%</small></div></article>
            <article><CircleHelp size={29} /><div><span>Offline</span><b>0</b><small>0%</small></div></article>
            <article><Network size={29} /><div><span>Clients</span><b>248</b><small>Connected</small></div></article>
            <article><Wifi size={29} /><div><span>Hotspots</span><b>5</b><small>Active</small></div></article>
            <article><RefreshCw size={29} /><div><span>Last Sync</span><b>2 min ago</b></div></article>
          </section>

          <section className="matrix-connector-demo__main-grid">
            <article className="matrix-connector-demo__panel">
              <header><span><Activity size={19} /> Connector Status</span><b>Active</b></header>
              <div className="matrix-connector-demo__status-body">
                <div className="matrix-connector-demo__status-ring"><ShieldCheck size={50} /><b>Active</b></div>
                <dl>
                  <div><dt>Connector Version</dt><dd>v1.0.0</dd></div>
                  <div><dt>Application Status</dt><dd className="good">Running</dd></div>
                  <div><dt>Service Status</dt><dd className="good">Active</dd></div>
                  <div><dt>Machine Name</dt><dd>DESKTOP-GP</dd></div>
                  <div><dt>Operating System</dt><dd>Windows 11 Pro</dd></div>
                  <div><dt>Last Heartbeat</dt><dd>2 min ago</dd></div>
                </dl>
              </div>
            </article>

            <article className="matrix-connector-demo__panel">
              <header><span><Router size={19} /> Router Connection</span><button type="button">Test Connection</button></header>
              <div className="matrix-connector-demo__router-status">
                <div className="matrix-connector-demo__router-device"><Router size={64} /><b>MikroTik</b></div>
                <dl>
                  <div><dt>Router IP / Gateway</dt><dd>192.168.88.1</dd></div>
                  <div><dt>RouterOS Version</dt><dd>6.49.15</dd></div>
                  <div><dt>API Port</dt><dd>8728</dd></div>
                  <div><dt>Connection Status</dt><dd><span className="matrix-connector-demo__pill good">Connected</span></dd></div>
                </dl>
              </div>
            </article>
          </section>

          <section className="matrix-connector-demo__bottom-grid">
            <article className="matrix-connector-demo__panel">
              <header><span><Search size={19} /> Network Discovery</span><button type="button">Scan Networks</button></header>
              <div className="matrix-connector-demo__table">
                <div className="matrix-connector-demo__table-head"><b>Gateway</b><b>Router Name</b><b>Status</b><b>Action</b></div>
                <div className="matrix-connector-demo__table-row"><span>192.168.88.1</span><span>MikroTik Main</span><span className="matrix-connector-demo__pill good">Online</span><button type="button">View</button></div>
                <div className="matrix-connector-demo__table-row"><span>192.168.10.1</span><span>MikroTik Branch</span><span className="matrix-connector-demo__pill good">Online</span><button type="button">View</button></div>
                <div className="matrix-connector-demo__table-row"><span>192.168.20.1</span><span>MikroTik Office</span><span className="matrix-connector-demo__pill">Offline</span><button type="button">View</button></div>
              </div>
            </article>

            <article className="matrix-connector-demo__panel">
              <header><span><Activity size={19} /> Recent Activity</span><button type="button">View All</button></header>
              <div className="matrix-connector-demo__activity">
                <div><i className="good" /><span><b>Router MikroTik Main connected</b><small>2 min ago</small></span></div>
                <div><i className="blue" /><span><b>Synchronization completed</b><small>2 min ago</small></span></div>
                <div><i className="yellow" /><span><b>New client session (2)</b><small>3 min ago</small></span></div>
              </div>
            </article>

            <article className="matrix-connector-demo__panel">
              <header><span><Bolt size={19} /> Quick Actions</span></header>
              <div className="matrix-connector-demo__actions">
                <button type="button"><Search size={22} /><span>Discover Networks</span></button>
                <button type="button"><RefreshCw size={22} /><span>Sync Now</span></button>
                <button className="yellow" type="button"><Cog size={22} /><span>Configure Routers</span></button>
                <button className="navy" type="button"><Logs size={22} /><span>View Logs</span></button>
                <button className="green" type="button"><Wifi size={22} /><span>Manage Hotspots</span></button>
                <button className="green" type="button"><Gauge size={22} /><span>Restart Connector</span></button>
              </div>
            </article>
          </section>
        </div>
      </section>
    </main>
  )
}
