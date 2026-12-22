import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
function write(file, value) {
  fs.writeFileSync(path.join(root, file), value);
}
function replace(file, before, after) {
  const value = read(file);
  if (!value.includes(before)) {
    throw new Error(`Brand patch anchor not found in ${file}: ${before.slice(0, 80)}`);
  }
  write(file, value.replace(before, after));
}

// Package metadata is maintained directly in the vendored first-party manifests.

// Independent navigation and product shell.
write('apps/web/src/components/Nav.tsx', `import { NavLink, useLocation } from 'react-router-dom';
import { ThemeSwitcher } from './ThemeSwitcher';

const items = [
  { href: '/feeds', title: '公众号订阅', caption: '订阅源与文章', icon: '▤' },
  { href: '/accounts', title: '微信读书账号', caption: '登录与凭证管理', icon: '◉' },
];

export default function Nav() {
  const { pathname } = useLocation();

  return (
    <aside className="w2r-sidebar">
      <div className="w2r-brand">
        <div className="w2r-brand-mark" aria-hidden="true">W</div>
        <div className="w2r-brand-copy">
          <strong>WeChat2RSS</strong>
          <span>公众号订阅中心</span>
        </div>
      </div>

      <div className="w2r-nav-label">工作台</div>
      <nav className="w2r-nav-list" aria-label="主导航">
        {items.map((item) => (
          <NavLink
            key={item.href}
            to={item.href}
            className={({ isActive }) => 'w2r-nav-item ' + (isActive || (item.href === '/feeds' && pathname === '/') ? 'is-active' : '')}
          >
            <span className="w2r-nav-icon" aria-hidden="true">{item.icon}</span>
            <span className="w2r-nav-copy">
              <strong>{item.title}</strong>
              <small>{item.caption}</small>
            </span>
          </NavLink>
        ))}
      </nav>

      <div className="w2r-sidebar-bottom">
        <div className="w2r-sidebar-note">
          <span className="w2r-note-dot" />
          <span>本地部署 · 数据自主掌控</span>
        </div>
        <div className="w2r-sidebar-tools">
          <span>外观</span>
          <ThemeSwitcher />
        </div>
        <div className="w2r-sidebar-version">WeChat2RSS <span>v{__APP_VERSION__} · 自托管 RSS 服务</span></div>
      </div>
    </aside>
  );
}
`);

write('apps/web/src/layouts/base.tsx', `import { Toaster } from 'sonner';
import { Outlet, useLocation } from 'react-router-dom';
import Nav from '../components/Nav';

const pageTitles: Record<string, string> = {
  '/': '公众号订阅',
  '/feeds': '公众号订阅',
  '/accounts': '账号管理',
  '/login': '访问验证',
};

export function BaseLayout() {
  const { pathname } = useLocation();
  const title = pathname.startsWith('/feeds') || pathname === '/'
    ? pageTitles['/feeds']
    : pageTitles[pathname] || 'WeChat2RSS';

  return (
    <div className="w2r-app-shell">
      <Nav />
      <main className="w2r-main">
        <header className="w2r-page-topbar">
          <div>
            <div className="w2r-eyebrow">WECHAT2RSS / WORKSPACE</div>
            <h1>{title}</h1>
          </div>
          <div className="w2r-topbar-tag"><span /> 自托管服务</div>
        </header>
        <section className="w2r-page-content">
          <Outlet />
        </section>
      </main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
`);

write('apps/web/src/index.css', `@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #172033;
  background: #f4f6fb;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  --w2r-ink: #172033;
  --w2r-muted: #7d8799;
  --w2r-line: #e8ecf3;
  --w2r-primary: #2563eb;
  --w2r-surface: #ffffff;
}
* { box-sizing: border-box; }
html, body, #root { min-height: 100%; margin: 0; }
body { background: #f4f6fb; }
button, input, textarea { font: inherit; }
.w2r-app-shell { min-height: 100vh; display: flex; }
.w2r-sidebar {
  width: 258px; flex: 0 0 258px; min-height: 100vh; padding: 28px 18px 20px;
  background: #101a2d; color: #eaf0fb; display: flex; flex-direction: column;
}
.w2r-brand { display:flex; align-items:center; gap:12px; padding: 0 10px 36px; }
.w2r-brand-mark {
  width: 42px; height: 42px; border-radius: 14px; display:grid; place-items:center;
  color:#fff; font-size:21px; font-weight:800; background:linear-gradient(145deg,#2d8cff,#2355d9);
  box-shadow:0 8px 24px #1d4ed855;
}
.w2r-brand-copy { display:flex; flex-direction:column; gap:3px; }
.w2r-brand-copy strong { font-size:16px; letter-spacing:.1px; color:#fff; }
.w2r-brand-copy span { font-size:11px; color:#94a3b8; letter-spacing:1px; }
.w2r-nav-label { padding:0 12px 12px; color:#66748d; font-size:10px; font-weight:700; letter-spacing:1.5px; }
.w2r-nav-list { display:flex; flex-direction:column; gap:7px; }
.w2r-nav-item { display:flex; align-items:center; gap:12px; padding:12px; border-radius:12px; color:#aab6ca; text-decoration:none; transition:.18s ease; }
.w2r-nav-item:hover { background:#ffffff0d; color:#fff; }
.w2r-nav-item.is-active { background:linear-gradient(100deg,#2563eb33,#2563eb12); color:#fff; box-shadow:inset 3px 0 #4d91ff; }
.w2r-nav-icon { width:34px; height:34px; border-radius:10px; display:grid; place-items:center; background:#ffffff0d; font-size:17px; }
.w2r-nav-item.is-active .w2r-nav-icon { background:#2563eb; }
.w2r-nav-copy { display:flex; flex-direction:column; gap:3px; }
.w2r-nav-copy strong { font-size:13px; font-weight:650; }
.w2r-nav-copy small { font-size:10px; color:#8190a8; }
.w2r-sidebar-bottom { margin-top:auto; display:flex; flex-direction:column; gap:16px; padding:16px 9px 0; }
.w2r-sidebar-note { display:flex; align-items:center; gap:8px; color:#a7b5c9; font-size:11px; padding:12px; border:1px solid #ffffff14; border-radius:10px; }
.w2r-note-dot, .w2r-topbar-tag span { width:7px; height:7px; border-radius:50%; background:#36c98f; box-shadow:0 0 0 4px #36c98f20; }
.w2r-sidebar-tools { display:flex; justify-content:space-between; align-items:center; padding:0 8px; color:#8998af; font-size:12px; }
.w2r-sidebar-version { padding:14px 8px 0; border-top:1px solid #ffffff14; color:#dce5f2; font-size:11px; display:flex; flex-direction:column; gap:4px; }
.w2r-sidebar-version span { color:#6f7f98; font-size:10px; }
.w2r-main { min-width:0; flex:1; padding:30px 38px 38px; }
.w2r-page-topbar { display:flex; justify-content:space-between; align-items:center; margin:0 auto 26px; max-width:1500px; }
.w2r-eyebrow { color:#98a2b3; font-size:9px; font-weight:750; letter-spacing:1.7px; margin-bottom:7px; }
.w2r-page-topbar h1 { margin:0; color:#172033; font-size:25px; line-height:1.2; font-weight:750; letter-spacing:-.6px; }
.w2r-topbar-tag { display:flex; align-items:center; gap:9px; padding:9px 13px; border:1px solid #e6ebf2; border-radius:99px; background:#fff; color:#657186; font-size:11px; }
.w2r-page-content { max-width:1500px; margin:0 auto; min-width:0; }
.w2r-feeds-page { display:grid !important; grid-template-columns:260px minmax(0,1fr); gap:18px; height:calc(100vh - 145px) !important; min-height:560px; }
.w2r-source-sidebar, .w2r-feed-main, .w2r-accounts-page, .w2r-login-page { background:#fff; border:1px solid var(--w2r-line); border-radius:17px; box-shadow:0 8px 30px #1d2c4a08; }
.w2r-source-sidebar { width:auto !important; min-width:0; padding:18px !important; height:100% !important; overflow:hidden; }
.w2r-source-sidebar .pb-4 { padding-bottom:17px; border-bottom:1px solid #edf0f5; margin-bottom:12px; }
.w2r-source-sidebar .overflow-y-auto { height:calc(100% - 76px) !important; }
.w2r-feed-main { min-width:0; padding:18px; overflow:hidden; }
.w2r-feed-main > .p-4 { padding:2px 2px 16px !important; border-bottom:1px solid #edf0f5; align-items:center; }
.w2r-feed-main > .p-2 { padding:14px 0 0 !important; }
.w2r-accounts-page { padding:22px; min-height:420px; }
.w2r-accounts-page .w2r-page-header { margin:0 0 20px !important; padding-bottom:18px; border-bottom:1px solid #edf0f5; align-items:center; }
.w2r-login-page { max-width:440px; margin:7vh auto; padding:30px; }
.w2r-page-content .text-medium { color:#172033; }
.w2r-page-content [data-slot="base"] { border-color:#e8ecf3; }
.w2r-page-content table { border-collapse:separate; border-spacing:0 5px; }
.w2r-page-content thead th { color:#8b95a5; font-size:11px; font-weight:650; background:#f8f9fc; }
.w2r-page-content tbody tr { background:#fff; }
.w2r-page-content tbody td { color:#344054; font-size:12px; }
.w2r-page-content button[data-hover], .w2r-page-content [role="button"] { transition:all .18s ease; }
.w2r-page-content input, .w2r-page-content textarea { font-size:13px; }
@media (max-width: 900px) {
  .w2r-sidebar { width:76px; flex-basis:76px; padding:20px 10px; }
  .w2r-brand { justify-content:center; padding:0 0 30px; }
  .w2r-brand-copy, .w2r-nav-label, .w2r-nav-copy, .w2r-sidebar-bottom { display:none; }
  .w2r-nav-item { justify-content:center; padding:10px 4px; }
  .w2r-main { padding:22px 16px; }
  .w2r-feeds-page { grid-template-columns:1fr; height:auto !important; }
  .w2r-source-sidebar { height:auto !important; max-height:240px; }
  .w2r-feed-main { min-height:520px; }
}
@media (max-width: 560px) {
  .w2r-main { padding:18px 10px; }
  .w2r-page-topbar { margin-bottom:16px; }
  .w2r-page-topbar h1 { font-size:21px; }
  .w2r-topbar-tag { display:none; }
  .w2r-accounts-page { padding:12px; overflow-x:auto; }
}
`);


/* Dedicated account center styles. */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
.w2r-accounts-page { padding:26px !important; min-height:420px; }
.w2r-account-intro { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:2px 2px 24px; border-bottom:1px solid var(--w2r-line); }
.w2r-section-kicker { color:#94a0b2; font-size:9px; font-weight:800; letter-spacing:1.6px; margin-bottom:7px; }
.w2r-account-intro h2 { margin:0; font-size:20px; line-height:1.35; color:#19243a; font-weight:750; }
.w2r-account-intro p { margin:7px 0 0; color:#8993a4; font-size:12px; }
.w2r-account-stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:13px; padding:20px 0; }
.w2r-stat-card { display:flex; flex-direction:column; gap:7px; padding:17px 19px; border:1px solid #edf0f5; border-radius:13px; background:linear-gradient(145deg,#fff,#fafbfe); }
.w2r-stat-card span { color:#8993a4; font-size:11px; }
.w2r-stat-card strong { color:#1e2a40; font-size:25px; line-height:1.2; font-weight:750; }
.w2r-stat-card strong.w2r-stat-online { color:#15966b; font-size:17px; padding:4px 0; }
.w2r-stat-card small { color:#a0a9b7; font-size:10px; }
.w2r-account-table { border:1px solid #edf0f5; border-radius:14px; overflow:hidden; padding:0 16px 12px; }
.w2r-table-heading { display:flex; align-items:center; justify-content:space-between; padding:17px 2px 13px; }
.w2r-table-heading h3 { margin:0; color:#253149; font-size:14px; font-weight:700; }
.w2r-table-heading p { margin:4px 0 0; color:#98a1b0; font-size:10px; }
.w2r-refresh-label { color:#8995a7; font-size:10px; }
.w2r-account-table thead th { height:39px; background:#f7f9fc !important; }
.w2r-account-table tbody td { height:57px; border-bottom:1px solid #f0f2f6; }
.w2r-account-id { color:#8994a5; font-family:ui-monospace,monospace; font-size:11px; }
.w2r-account-name { color:#344158; font-size:12px; }
.w2r-account-actions { display:flex; align-items:center; gap:7px; }
.w2r-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; padding:48px 12px; color:#9aa5b5; }
.w2r-empty-state span { display:grid; place-items:center; width:42px; height:42px; margin-bottom:4px; border-radius:14px; background:#f0f4fb; color:#6f8fca; font-size:19px; }
.w2r-empty-state strong { color:#536176; font-size:13px; }
.w2r-empty-state p { margin:0; font-size:11px; }
.w2r-qr-heading { padding:22px 24px 8px; font-size:16px; color:#202c42; }
.w2r-qr-content { display:flex; flex-direction:column; align-items:center; padding:0 10px 22px; text-align:center; }
.w2r-qr-content > p { margin:0 0 17px; color:#8994a5; font-size:12px; }
.w2r-qr-frame { position:relative; display:grid; place-items:center; padding:17px; border:1px solid #e9edf4; border-radius:16px; background:#fff; }
.w2r-qr-overlay { position:absolute; z-index:1; inset:0; display:grid; place-items:center; padding:15px; border-radius:16px; background:#fffffff0; color:#d14b4b; font-size:13px; }
.w2r-qr-loading { display:flex; align-items:center; gap:10px; min-height:220px; color:#8792a3; font-size:12px; }
.w2r-qr-status { margin-top:15px; color:#3d4c65; font-size:12px; font-weight:650; }
.w2r-qr-tip { margin-top:8px; color:#a2aab7; font-size:10px; }
@media (max-width:700px) {
  .w2r-accounts-page { padding:15px !important; }
  .w2r-account-intro { align-items:flex-start; flex-direction:column; }
  .w2r-account-stats { grid-template-columns:1fr; gap:8px; }
  .w2r-stat-card { padding:12px 15px; }
  .w2r-stat-card strong { font-size:20px; }
  .w2r-account-table { overflow-x:auto; padding:0 10px 10px; }
}
`);


/* Subscription workspace and article reading surface. */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
.w2r-feeds-page { align-items:stretch; }
.w2r-source-sidebar { display:flex; flex-direction:column; }
.w2r-source-sidebar > div:first-child { gap:12px; }
.w2r-source-sidebar button { border-radius:9px; font-weight:650; }
.w2r-feed-main { display:flex; flex-direction:column; }
.w2r-feed-main > div:first-child { flex-wrap:wrap; gap:12px; }
.w2r-feed-main > div:first-child h3 { color:#202c42; font-size:16px; font-weight:750; }
.w2r-feed-main > div:first-child a { font-size:11px; font-weight:600; }
.w2r-feed-main > div:first-child [data-slot="base"] { flex-shrink:0; }
.w2r-feed-main > div:last-child { flex:1; min-height:0; overflow:auto; }
.w2r-feed-main table { border-spacing:0; }
.w2r-feed-main thead th { padding:12px 14px; border-bottom:1px solid #edf0f5; }
.w2r-feed-main tbody tr { background:transparent; }
.w2r-feed-main tbody tr:hover { background:#f8faff; }
.w2r-feed-main tbody td { padding:12px 14px; border-bottom:1px solid #f0f2f6; }
.w2r-feed-main tbody td a { font-size:12px; line-height:1.65; }
.w2r-feed-main tbody td:last-child { color:#8d98a8; white-space:nowrap; }
.w2r-feed-main [data-slot="wrapper"] { box-shadow:none; }
@media (max-width:900px) {
  .w2r-feeds-page { display:flex !important; flex-direction:column; }
  .w2r-source-sidebar { max-height:235px; }
  .w2r-feed-main { min-height:560px; }
}
`);


/* Access-code login page. */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
.w2r-login-page { width:min(440px,calc(100% - 32px)); margin:8vh auto; padding:32px; border:1px solid #e8ecf3; border-radius:19px; background:#fff; box-shadow:0 18px 60px #1d2c4a10; }
.w2r-login-brand { display:flex; align-items:center; gap:12px; padding-bottom:28px; border-bottom:1px solid #edf0f5; }
.w2r-login-mark { display:grid; place-items:center; width:42px; height:42px; border-radius:14px; background:linear-gradient(145deg,#2d8cff,#2355d9); color:#fff; font-size:21px; font-weight:800; }
.w2r-login-brand div { display:flex; flex-direction:column; gap:3px; }
.w2r-login-brand strong { color:#1b2940; font-size:16px; }
.w2r-login-brand small { color:#96a0af; font-size:10px; }
.w2r-login-heading { padding:26px 0 8px; }
.w2r-login-heading > span { color:#8c9ab0; font-size:9px; font-weight:800; letter-spacing:1.7px; }
.w2r-login-heading h2 { margin:8px 0; color:#1c2940; font-size:23px; font-weight:750; }
.w2r-login-heading p { margin:0; color:#8792a3; font-size:12px; line-height:1.8; }
.w2r-login-form { display:flex; flex-direction:column; gap:17px; padding-top:18px; }
.w2r-login-submit { width:100%; height:44px; border-radius:10px; font-weight:650; }
.w2r-login-footer { padding-top:25px; text-align:center; color:#a2aab7; font-size:10px; }
@media (max-width:560px) { .w2r-login-page { margin:5vh auto; padding:24px 20px; } }
`);

// Feed, account, and login page markup is maintained directly in first-party source.



console.log('[WeChat2RSS] independent product branding and interface applied');


/* Independent article list presentation. */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
/* Article reading list */
.w2r-article-list { min-height:420px; padding:8px 10px 24px; }
.w2r-article-list-head { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; padding:13px 8px 18px; border-bottom:1px solid var(--w2r-line); }
.w2r-article-list-head h2 { margin:0; color:#1e2a40; font-size:18px; font-weight:750; letter-spacing:-.3px; }
.w2r-article-count { color:#929daf; font-size:11px; padding-bottom:3px; }
.w2r-article-items { display:flex; flex-direction:column; }
.w2r-article-row { display:flex; align-items:center; gap:15px; min-height:82px; padding:15px 10px; border-bottom:1px solid #edf0f5; transition:background .16s ease; }
.w2r-article-row:hover { background:#f8faff; }
.w2r-article-marker { width:34px; height:34px; flex:0 0 34px; display:grid; place-items:center; border-radius:11px; background:#eef4ff; }
.w2r-article-marker span { width:9px; height:9px; border-radius:3px; background:#5284df; box-shadow:0 0 0 4px #dce8ff; }
.w2r-article-copy { min-width:0; flex:1; }
.w2r-article-title { display:block; overflow:hidden; color:#29364d; font-size:13px; line-height:1.6; font-weight:650; text-decoration:none; text-overflow:ellipsis; white-space:nowrap; }
.w2r-article-title:hover { color:#2563eb; }
.w2r-article-meta { display:flex; align-items:center; flex-wrap:wrap; gap:10px; margin-top:7px; color:#98a2b2; font-size:10px; }
.w2r-article-meta span { padding-left:10px; border-left:1px solid #e2e7ef; }
.w2r-article-open { display:grid; place-items:center; width:30px; height:30px; flex:0 0 30px; border:1px solid #edf0f5; border-radius:9px; color:#8b98ab; text-decoration:none; font-size:15px; }
.w2r-article-open:hover { border-color:#cbdaf8; background:#f0f5ff; color:#2563eb; }
.w2r-article-pagination { display:flex; justify-content:center; padding:22px 0 8px; color:#a0a9b7; font-size:10px; }
.w2r-load-more { min-width:150px; border:1px solid #e7ecf5; background:#fff !important; color:#52627b !important; font-size:11px; }
.w2r-article-state,.w2r-article-empty { min-height:380px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; color:#8e9aac; text-align:center; }
.w2r-article-state strong,.w2r-article-empty strong { color:#536176; font-size:13px; }
.w2r-article-state span,.w2r-article-empty span { color:#9aa5b5; font-size:11px; }
.w2r-article-empty-icon { display:grid; place-items:center; width:48px; height:48px; margin-bottom:5px; border-radius:15px; background:#edf3ff; color:#4778d0; font-size:20px; font-weight:750; }
@media(max-width:640px) {
 .w2r-article-list { padding:4px 0 18px; }
 .w2r-article-row { gap:10px; padding:13px 5px; }
 .w2r-article-marker { width:29px; height:29px; flex-basis:29px; }
 .w2r-article-title { white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
 .w2r-article-open { width:27px; height:27px; flex-basis:27px; }
}
`);


/* Expired login QR state */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
.w2r-qr-expired {
  display:flex; flex-direction:column; align-items:center; gap:10px;
  justify-content:center; width:224px; min-height:224px; padding:22px;
  border:1px dashed #dce3ee; border-radius:16px; background:#f8faff;
  text-align:center;
}
.w2r-qr-expired strong { color:#344158; font-size:14px; }
.w2r-qr-expired span { color:#8994a5; font-size:11px; line-height:1.6; overflow-wrap:anywhere; }
`);

/* First-party subscription navigation */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
.w2r-feed-nav { display:flex; flex-direction:column; gap:5px; height:calc(100% - 75px); overflow-y:auto; padding:3px 2px 12px; }
.w2r-feed-nav-item { display:flex; align-items:center; gap:11px; min-width:0; padding:10px 9px; border:1px solid transparent; border-radius:12px; color:#59667b; text-decoration:none; transition:background .16s ease,border-color .16s ease,color .16s ease; }
.w2r-feed-nav-item:hover { background:#f7f9fd; color:#26364f; }
.w2r-feed-nav-item.is-active { background:#eff5ff; border-color:#dce8ff; color:#2459b5; }
.w2r-feed-nav-avatar { width:36px !important; height:36px !important; flex:0 0 36px; border-radius:11px !important; }
.w2r-feed-nav-all { display:grid; place-items:center; background:#eaf1ff; color:#3973cf; font-size:15px; font-weight:750; }
.w2r-feed-nav-copy { display:flex; flex-direction:column; gap:4px; min-width:0; flex:1; }
.w2r-feed-nav-copy strong { overflow:hidden; color:inherit; font-size:12px; font-weight:650; text-overflow:ellipsis; white-space:nowrap; }
.w2r-feed-nav-copy small { overflow:hidden; color:#9aa4b3; font-size:9px; text-overflow:ellipsis; white-space:nowrap; }
.w2r-feed-nav-count { display:grid; place-items:center; min-width:22px; height:22px; padding:0 6px; border-radius:7px; background:#f0f3f8; color:#8290a4; font-size:10px; }
.w2r-feed-nav-status { width:6px; height:6px; flex:0 0 6px; border-radius:50%; background:#d7a34c; }
.w2r-feed-nav-status.is-on { background:#30b783; box-shadow:0 0 0 3px #30b7831c; }
.w2r-feed-nav-empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:42px 8px; color:#9aa5b5; text-align:center; }
.w2r-feed-nav-empty span { display:grid; place-items:center; width:34px; height:34px; border-radius:11px; background:#f0f4fb; color:#5482d1; font-size:20px; }
.w2r-feed-nav-empty strong { color:#59677d; font-size:11px; }
.w2r-feed-nav-empty small { color:#a0a9b7; font-size:9px; }
@media(max-width:900px) { .w2r-feed-nav { height:auto; max-height:180px; } }
`);


/* Complete light/dark palette. The sidebar keeps its brand navy in both modes. */
fs.appendFileSync(path.join(root, 'apps/web/src/index.css'), String.raw`
:root { color-scheme: light; }
html.dark {
  color-scheme: dark;
  --w2r-ink: #e5eaf3;
  --w2r-muted: #9aa8bc;
  --w2r-line: #273449;
  --w2r-primary: #79a9ff;
  --w2r-surface: #151f30;
  background: #0b1220;
  color: #e5eaf3;
}
html.dark body, html.dark #root { background: #0b1220; color: #e5eaf3; }
html.dark .w2r-main { background: #0b1220; }
html.dark .w2r-page-topbar h1,
html.dark .w2r-page-content .text-medium,
html.dark .w2r-account-intro h2,
html.dark .w2r-stat-card strong,
html.dark .w2r-table-heading h3,
html.dark .w2r-article-list-head h2,
html.dark .w2r-feed-main > div:first-child h3 { color: #e5eaf3 !important; }
html.dark .w2r-eyebrow,
html.dark .w2r-account-intro p,
html.dark .w2r-stat-card span,
html.dark .w2r-stat-card small,
html.dark .w2r-table-heading p,
html.dark .w2r-refresh-label,
html.dark .w2r-article-count { color: #91a0b6 !important; }
html.dark .w2r-topbar-tag,
html.dark .w2r-source-sidebar,
html.dark .w2r-feed-main,
html.dark .w2r-accounts-page,
html.dark .w2r-login-page,
html.dark .w2r-account-table {
  background: #151f30 !important;
  border-color: #29364b !important;
  color: #e5eaf3;
  box-shadow: 0 8px 30px #00000020;
}
html.dark .w2r-topbar-tag { color: #b5c1d2 !important; }
html.dark .w2r-stat-card {
  background: linear-gradient(145deg,#1b283b,#151f30) !important;
  border-color: #2a384d !important;
}
html.dark .w2r-account-intro,
html.dark .w2r-table-heading,
html.dark .w2r-account-table thead th,
html.dark .w2r-account-table tbody td,
html.dark .w2r-feed-main > .p-4,
html.dark .w2r-feed-main thead th,
html.dark .w2r-feed-main tbody td,
html.dark .w2r-article-list-head,
html.dark .w2r-article-row { border-color: #2a384d !important; }
html.dark .w2r-account-table thead th,
html.dark .w2r-feed-main thead th { background: #1d2a3d !important; color: #aebbd0 !important; }
html.dark .w2r-account-table tbody tr,
html.dark .w2r-feed-main tbody tr { background: transparent !important; }
html.dark .w2r-account-table tbody td,
html.dark .w2r-account-name,
html.dark .w2r-account-id,
html.dark .w2r-feed-main tbody td,
html.dark .w2r-feed-main tbody td a { color: #d0d9e7 !important; }
html.dark .w2r-feed-main tbody tr:hover,
html.dark .w2r-article-row:hover { background: #1c2a40 !important; }
html.dark .w2r-feed-nav-item { color: #b2bfd2; }
html.dark .w2r-feed-nav-item:hover { background: #1d2b40; color: #f1f5fb; }
html.dark .w2r-feed-nav-item.is-active { background: #1d3558; border-color: #2b4c78; color: #a9c8ff; }
html.dark .w2r-feed-nav-copy small,
html.dark .w2r-article-meta,
html.dark .w2r-article-count { color: #91a0b6 !important; }
html.dark .w2r-article-title { color: #d9e2ef; }
html.dark .w2r-article-marker,
html.dark .w2r-article-empty-icon,
html.dark .w2r-empty-state span { background: #20334e; color: #9fc1ff; }
html.dark .w2r-article-open { border-color: #34445d; color: #aab9cf; }
html.dark .w2r-article-open:hover { background: #20334e; border-color: #49658e; }
html.dark .w2r-load-more { background: #202d41 !important; border-color: #35445a !important; color: #d6e0ee !important; }
html.dark .w2r-empty-state,
html.dark .w2r-article-state,
html.dark .w2r-article-empty { color: #9aa9bd; }
html.dark .w2r-empty-state strong,
html.dark .w2r-article-state strong,
html.dark .w2r-article-empty strong { color: #dbe4f0; }
html.dark .w2r-qr-frame { background: #fff !important; border-color: #46546a; }
html.dark .w2r-qr-expired { background: #1c293c; border-color: #3a4b65; }
html.dark .w2r-qr-expired strong { color: #e5eaf3; }
html.dark .w2r-qr-expired span { color: #aab8cb; }
html.dark .w2r-login-brand strong,
html.dark .w2r-login-heading h2 { color: #e5eaf3; }
html.dark .w2r-login-brand small,
html.dark .w2r-login-heading p,
html.dark .w2r-login-footer { color: #9aa9bd; }
html.dark .w2r-login-brand { border-color: #2a384d; }
html.dark .w2r-page-content [data-slot="base"] { border-color: #34445a; }
html.dark .w2r-page-content input,
html.dark .w2r-page-content textarea { color: #e5eaf3; }
html.dark .w2r-page-content input::placeholder,
html.dark .w2r-page-content textarea::placeholder { color: #8292a9; }
.w2r-theme-switcher { display:flex; align-items:center; gap:3px; padding:3px; border:1px solid #ffffff20; border-radius:10px; background:#ffffff0c; }
.w2r-theme-switcher button { display:flex; align-items:center; justify-content:center; gap:4px; min-height:29px; padding:0 7px; border:0; border-radius:7px; background:transparent; color:#aebbd0; cursor:pointer; font-size:10px; transition:background .15s ease,color .15s ease; }
.w2r-theme-switcher button:hover { background:#ffffff14; color:#fff; }
.w2r-theme-switcher button.is-active { background:#ffffff20; color:#fff; box-shadow:inset 0 0 0 1px #ffffff18; }
.w2r-theme-switcher button span:first-child { font-size:12px; line-height:1; }
@media(max-width:900px) { .w2r-theme-switcher button { padding:0 5px; } }
`);
