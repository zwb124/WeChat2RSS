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

// Package metadata
{
  const file = 'package.json';
  const data = JSON.parse(read(file));
  data.name = 'wechat2rss';
  delete data.author;
  data.description = 'A self-hosted RSS service for WeChat Official Accounts.';
  write(file, JSON.stringify(data, null, 2) + '\n');
}
{
  const file = 'apps/web/package.json';
  const data = JSON.parse(read(file));
  data.name = 'wechat2rss-web';
  data.version = '1.0.0';
  write(file, JSON.stringify(data, null, 2) + '\n');
}

// Application runtime identifiers and metadata
replace(
  'apps/web/index.html',
  '<html lang="en">',
  '<html lang="zh-CN">',
);
replace('apps/web/index.html', '<title>WeWe RSS</title>', '<title>WeChat2RSS · 微信公众号订阅</title>');
replace('apps/web/index.html', '更好的公众号订阅方式', '自托管微信公众号 RSS 订阅服务');
replaceAllInFile('apps/web/index.html', '__WEWE_RSS_SERVER_ORIGIN_URL__', '__WECHAT2RSS_SERVER_ORIGIN_URL__');
replaceAllInFile('apps/web/index.html', '__WEWE_RSS_ENABLED_AUTH_CODE__', '__WECHAT2RSS_ENABLED_AUTH_CODE__');
replaceAllInFile('apps/web/index.html', '{{ weweRssServerOriginUrl }}', '{{ wechat2rssServerOriginUrl }}');
replaceAllInFile('apps/web/index.html', '{{ enabledAuthCode }}', '{{ enabledAuthCode }}');

replaceAllInFile('apps/web/src/utils/env.ts', '__WEWE_RSS_SERVER_ORIGIN_URL__', '__WECHAT2RSS_SERVER_ORIGIN_URL__');
replaceAllInFile('apps/web/src/utils/env.ts', '__WEWE_RSS_ENABLED_AUTH_CODE__', '__WECHAT2RSS_ENABLED_AUTH_CODE__');

// Keep generated TypeScript declarations and any other frontend references in sync.
function walk(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(relative);
    else if (/\.(ts|tsx|html)$/.test(entry.name)) {
      const value = read(relative);
      const updated = value
        .split('__WEWE_RSS_SERVER_ORIGIN_URL__').join('__WECHAT2RSS_SERVER_ORIGIN_URL__')
        .split('__WEWE_RSS_ENABLED_AUTH_CODE__').join('__WECHAT2RSS_ENABLED_AUTH_CODE__');
      if (updated !== value) write(relative, updated);
    }
  }
}
walk('apps/web/src');

fs.mkdirSync(path.join(root, 'apps/web/public'), { recursive: true });
write('apps/web/public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#2d8cff"/><stop offset="1" stop-color="#2355d9"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><path d="M13 19h8l7 22 7-22h7l7 22 7-22h8L51 48h-8l-7-21-7 21h-8z" fill="#fff"/></svg>`);


// Rebrand the server landing page and replace the inherited icon with the product mark.
replace('apps/server/src/app.service.ts', 'WeWe RSS', 'WeChat2RSS');
{
  const file = 'apps/server/src/app.controller.ts';
  let source = read(file);
  const faviconRoute = /  @Get\('favicon\.ico'\)[\s\S]*?\n  }\n\n  @Get\('\/dash\*'\)/;
  if (!faviconRoute.test(source)) throw new Error('Favicon route anchor not found');
  source = source.replace(faviconRoute, `  @Get('favicon.ico')
  getFavicon(@Response() res: Res) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="#2563eb"/><path d="M10 18h9l7 25 7-25h8l7 25 7-25h9L52 49h-9l-7-22-7 22h-9z" fill="#fff"/></svg>';
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  }

  @Get('/dash*')`);
  source = source.split('weweRssServerOriginUrl').join('wechat2rssServerOriginUrl');
  source = source.replace(/iconUrl: [\s\S]*?\n    };/, "iconUrl: '/favicon.ico',\n    };");
  write(file, source);
}

// Remove the retired third-party login relay as the server default.
replace(
  'apps/server/src/configuration.ts',
  "process.env.PLATFORM_URL || 'https://weread.111965.xyz'",
  "process.env.PLATFORM_URL || 'http://127.0.0.1:4100'",
);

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
        <div className="w2r-sidebar-version">WeChat2RSS <span>自托管 RSS 服务</span></div>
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
.w2r-login-page:before { content:"WeChat2RSS"; display:block; color:#172033; font-size:22px; font-weight:750; margin-bottom:22px; }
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
.w2r-source-sidebar [role="listbox"] { gap:5px; }
.w2r-source-sidebar [role="option"] { min-height:48px; border-radius:10px; color:#536176; font-size:12px; }
.w2r-source-sidebar [role="option"][aria-selected="true"] { background:#edf4ff !important; color:#245fcb !important; }
.w2r-source-sidebar [role="option"] img { border-radius:9px; }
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

// Add stable page hooks while preserving the existing data/query behavior.
replace('apps/web/src/pages/feeds/index.tsx', 'className="h-full flex justify-between"', 'className="w2r-feeds-page"');
replace('apps/web/src/pages/feeds/index.tsx', 'className="w-64 p-4 h-full"', 'className="w2r-source-sidebar"');
replace('apps/web/src/pages/feeds/index.tsx', 'className="flex-1 h-full flex flex-col"', 'className="w2r-feed-main"');
// The account page now owns its complete WeChat2RSS layout and does not need a wrapper patch.
// Login page markup is maintained as first-party WeChat2RSS source.

// Replace inherited export metadata and make feed actions read as first-party UI.
replace(
  'apps/web/src/pages/feeds/index.tsx',
  '<title>WeWeRSS 所有订阅源</title>',
  '<title>WeChat2RSS 全部订阅源</title>',
);
replace(
  'apps/web/src/pages/feeds/index.tsx',
  "link.download = 'WeWeRSS-All.opml';",
  "link.download = 'WeChat2RSS-All.opml';",
);
replace(
  'apps/web/src/pages/feeds/index.tsx',
  "const handleConfirm = async () => {\n    console.log('wxsLink', wxsLink);\n    // TODO show operation in progress",
  "const handleConfirm = async () => {\n    // Process each shared article URL and report each result.");


function replaceAllInFile(file, before, after) {
  const value = read(file);
  if (!value.includes(before)) throw new Error(`Brand patch anchor not found in ${file}: ${before}`);
  write(file, value.split(before).join(after));
}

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
