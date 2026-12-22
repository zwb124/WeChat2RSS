#!/usr/bin/env node
import http from 'node:http';
import { URL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const HOST = process.env.BRIDGE_HOST || '127.0.0.1';
const PORT = Number(process.env.BRIDGE_PORT || 4100);
const BASE = 'https://weread.qq.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const loginSessions = new Map();
const renewTimes = new Map();
const accountLocks = new Map();
// Cache renewal results against the exact cookie they replaced. This prevents
// a re-login for the same account ID from being shadowed by an older session.
const accountCookies = new Map();
const accountEpochs = new Map();

function accountEpoch(accountId) {
  return accountEpochs.get(accountId) || 0;
}
function invalidateAccountSession(accountId) {
  accountEpochs.set(accountId, accountEpoch(accountId) + 1);
  renewTimes.delete(accountId);
  accountCookies.delete(accountId);
}
function pruneExpiredState() {
  const now = Date.now();
  for (const [sessionId, session] of loginSessions) {
    if (now - session.createdAt > 10 * 60 * 1000) loginSessions.delete(sessionId);
  }
  for (const [accountId, renewedAt] of renewTimes) {
    if (now - renewedAt > 2 * 60 * 60 * 1000) {
      renewTimes.delete(accountId);
      accountCookies.delete(accountId);
    }
  }
}
const statePruneTimer = setInterval(pruneExpiredState, 5 * 60 * 1000);
statePruneTimer.unref?.();

function headers(cookie) {
  return {
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Origin: BASE,
    Referer: BASE + '/',
    ...(cookie ? { Cookie: cookie } : {}),
  };
}
function cookieString(jar) {
  return Array.from(jar.entries()).map(([k, v]) => k + '=' + v).join('; ');
}
function jarFromString(value) {
  const jar = new Map();
  for (const part of String(value || '').split(';')) {
    const item = part.trim();
    const i = item.indexOf('=');
    if (i > 0) jar.set(item.slice(0, i).trim(), item.slice(i + 1).trim());
  }
  return jar;
}
function setCookiesFromResponse(jar, response) {
  const values = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  for (const line of values) {
    const pair = String(line).split(';', 1)[0];
    const at = pair.indexOf('=');
    if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
}
async function request(url, options, jar, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 25000);
  let target = new URL(url);
  let method = String((options || {}).method || 'GET').toUpperCase();
  let body = (options || {}).body;

  try {
    // WeRead may redirect its web endpoints, but account cookies must never be
    // forwarded to another origin. Capture Set-Cookie on every hop.
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      const response = await fetch(target, {
        ...(options || {}),
        method,
        body,
        headers: {
          ...headers(jar ? cookieString(jar) : ''),
          ...((options || {}).headers || {}),
        },
        signal: controller.signal,
        redirect: 'manual',
      });

      if (jar) setCookiesFromResponse(jar, response);

      const isRedirect = [301, 302, 303, 307, 308].includes(response.status);
      const location = response.headers.get('location');
      if (!isRedirect || !location) return response;

      if (redirects === 5) {
        const error = new Error('微信读书接口重定向次数过多');
        error.status = 502;
        throw error;
      }

      const nextTarget = new URL(location, target);
      if (nextTarget.protocol !== 'https:' || nextTarget.origin !== BASE) {
        const error = new Error('微信读书接口跳转到了不受支持的域名，已阻止转发登录凭证');
        error.status = 502;
        throw error;
      }

      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')
      ) {
        method = 'GET';
        body = undefined;
      }
      target = nextTarget;
    }

    const error = new Error('微信读书接口重定向次数过多');
    error.status = 502;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
function cookieNames(jar) {
  return Array.from(jar.keys()).sort();
}
function loginDiagnostic(stage, details = {}) {
  // Never log QR UIDs, cookie values, user IDs, profile names or scan URLs.
  console.info('[WeChat2RSS] login diagnostic ' + JSON.stringify({ stage, ...details }));
}
async function jsonResponse(response, diagnostic) {
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); }
  catch {
    if (diagnostic) loginDiagnostic(diagnostic.stage, {
      httpStatus: response.status,
      contentType: response.headers.get('content-type') || '',
      bodyLength: text.length,
      cookieNames: diagnostic.jar ? cookieNames(diagnostic.jar) : [],
      parse: 'non-json',
    });
    const error = new Error('微信读书返回非 JSON（HTTP ' + response.status + '）');
    error.status = response.status;
    if (diagnostic) error.loginStage = diagnostic.stage;
    throw error;
  }
  // Some WeRead gateway errors wrap the actual CGI code/message one level
  // below the HTTP error envelope: { message, data: { errcode, errmsg } }.
  const detail = data && data.data && typeof data.data === 'object' ? data.data : {};
  const codeValue =
    (data && (data.errCode ?? data.errcode)) ??
    detail.errCode ?? detail.errcode ?? 0;
  const code = Number(codeValue);
  const message =
    (data && (data.errMsg || data.errmsg)) ||
    detail.errMsg || detail.errmsg ||
    (data && data.message) ||
    ('微信读书请求失败（HTTP ' + response.status + '，错误码 ' + code + '）');
  if (diagnostic) loginDiagnostic(diagnostic.stage, {
    httpStatus: response.status,
    topLevelKeys: Object.keys(data || {}).sort(),
    dataKeys: Object.keys(detail || {}).sort(),
    succeed: Boolean(data && (data.succeed || detail.succeed)),
    logicCode: data && (data.logicCode ?? detail.logicCode) != null
      ? String(data.logicCode ?? detail.logicCode).slice(0, 40) : null,
    errorCode: code,
    cookieNames: diagnostic.jar ? cookieNames(diagnostic.jar) : [],
  });
  if (!response.ok || code !== 0) {
    const error = new Error(message);
    error.status = response.status;
    error.wereadCode = code;
    if (diagnostic) error.loginStage = diagnostic.stage;
    throw error;
  }
  return data;
}
async function renewJar(jar) {
  const response = await request(BASE + '/web/login/renewal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json;charset=UTF-8' },
    body: JSON.stringify({ rq: '%2Fweb%2Fbook%2Fread', ql: false }),
  }, jar);
  const body = await response.text();
  if (!response.ok) { const error = new Error('Cookie 续期失败（HTTP ' + response.status + '）'); error.status = response.status; throw error; }
  let data = {};
  try { data = JSON.parse(body); } catch {}
  const code = Number(data && (data.errCode ?? data.errcode) || 0);
  if (code !== 0) { const error = new Error((data && (data.errMsg || data.errmsg)) || '微信读书拒绝续期 Cookie'); error.status = response.status; error.wereadCode = code; throw error; }
  return cookieString(jar);
}
async function verifyJar(jar) {
  const response = await request(BASE + '/web/shelf/sync?userVid=&synckey=0', {}, jar);
  const data = await jsonResponse(response);

  // An empty shelf is valid, but a successful JSON response without the
  // documented books array is not sufficient proof of an authenticated session.
  if (!data || typeof data !== 'object' || !Array.isArray(data.books)) {
    const error = new Error('微信读书登录状态校验失败：书架接口未返回有效数据，请重新扫码登录');
    error.status = 502;
    throw error;
  }

  return true;
}
async function authenticatedJson(url, jar, options, accountId, expectedEpoch = accountEpoch(accountId)) {
  let response = await request(url, options || {}, jar);
  try {
    return await jsonResponse(response);
  } catch (error) {
    const code = Number(error && error.wereadCode || 0);
    const status = Number(error && error.status || 0);
    const expired = status === 401 || [401, -2012, -2010, -2041].includes(code);
    if (!expired) throw error;
    if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();

    // A cached renewal timestamp must not prevent recovery after the API
    // explicitly rejects the current session. Serialize forced renewals per
    // account and reuse the resulting cookie for concurrent stale requests.
    await forceRefreshAccountCookie(jar, accountId, expectedEpoch);
    if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();

    response = await request(url, options || {}, jar);
    return jsonResponse(response);
  }
}
function replaceJar(target, cookie) {
  target.clear();
  for (const [key, value] of jarFromString(cookie)) target.set(key, value);
}
function rememberAccountCookie(accountId, jar, epoch) {
  if (accountEpoch(accountId) !== epoch) return;
  const cookie = cookieString(jar);
  if (!cookie) return;
  renewTimes.set(accountId, Date.now());
  accountCookies.set(accountId, { sourceCookie: cookie, cookie, epoch });
}
function accountSessionChangedError() {
  const error = new Error('账号登录凭证已更新，请重新发起本次请求');
  error.status = 401;
  return error;
}
async function runAccountRenewal(jar, accountId, sourceCookie, epoch = accountEpoch(accountId)) {
  if (!jar.has('wr_vid') || !jar.has('wr_rt')) {
    const error = new Error('账号 Cookie 缺少 wr_vid 或 wr_rt，无法自动续期，请重新扫码登录'); error.status = 401; throw error;
  }
  await renewJar(jar);
  await verifyJar(jar);
  const cookie = cookieString(jar);
  // An account may be deleted or re-authenticated while renewal is in flight.
  // Never let that old operation repopulate the invalidated session cache.
  if (accountEpoch(accountId) === epoch) {
    renewTimes.set(accountId, Date.now());
    accountCookies.set(accountId, { sourceCookie, cookie, epoch });
  }
  return cookie;
}
async function forceRefreshAccountCookie(jar, accountId, expectedEpoch = accountEpoch(accountId)) {
  const incomingCookie = cookieString(jar);
  const epoch = expectedEpoch;
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const cached = accountCookies.get(accountId);

  // Reuse a completed renewal only within the same account-session epoch.
  if (cached && cached.epoch === epoch && cached.sourceCookie === incomingCookie && cached.cookie !== incomingCookie) {
    replaceJar(jar, cached.cookie);
    return cached.cookie;
  }

  // Share only a renewal started for this exact cookie and session epoch.
  const existingLock = accountLocks.get(accountId);
  if (existingLock && existingLock.epoch === epoch && existingLock.sourceCookie === incomingCookie) {
    const renewed = await existingLock.promise;
    if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
    replaceJar(jar, renewed);
    return renewed;
  }

  const renewalJar = jarFromString(incomingCookie);
  const lock = {
    sourceCookie: incomingCookie,
    epoch,
    promise: runAccountRenewal(renewalJar, accountId, incomingCookie, epoch),
  };
  accountLocks.set(accountId, lock);
  try {
    const cookie = await lock.promise;
    if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
    replaceJar(jar, cookie);
    return cookie;
  } finally {
    if (accountLocks.get(accountId) === lock) accountLocks.delete(accountId);
  }
}
async function refreshAccountCookie(cookie, accountId, expectedEpoch = accountEpoch(accountId)) {
  const epoch = expectedEpoch;
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const cached = accountCookies.get(accountId);
  if (cached && cached.epoch === epoch && cached.sourceCookie === cookie && cached.cookie !== cookie) {
    cookie = cached.cookie;
  }

  const now = Date.now();
  if (
    cached &&
    cached.epoch === epoch &&
    cached.cookie === cookie &&
    now - (renewTimes.get(accountId) || 0) < 35 * 60 * 1000
  ) {
    return cookie;
  }

  const existingLock = accountLocks.get(accountId);
  if (existingLock && existingLock.epoch === epoch && existingLock.sourceCookie === cookie) {
    const renewed = await existingLock.promise;
    if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
    return renewed;
  }

  const jar = jarFromString(cookie);
  const lock = {
    sourceCookie: cookie,
    epoch,
    promise: runAccountRenewal(jar, accountId, cookie, epoch),
  };
  accountLocks.set(accountId, lock);
  try {
    const renewed = await lock.promise;
    if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
    return renewed;
  } finally { if (accountLocks.get(accountId) === lock) accountLocks.delete(accountId); }
}
function meta(html, wanted) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const key = (tag.match(/(?:property|name)=["']([^"']+)["']/i) || [])[1] || '';
    if (key.toLowerCase() !== wanted.toLowerCase()) continue;
    const value = (tag.match(/content=["']([^"']*)["']/i) || [])[1] || '';
    return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  }
  return '';
}
function decodeBiz(value) {
  const candidates = [value, String(value || '').replace(/-/g, '+').replace(/_/g, '/')];
  for (const candidate of candidates) {
    try {
      const decoded = Buffer.from(candidate, 'base64').toString('utf8').replace(/\0/g, '').trim();
      if (/^\d+$/.test(decoded)) return decoded;
    } catch {}
  }
  return '';
}
async function getMpInfo(articleUrl, cookie, accountId) {
  let parsedUrl;
  try { parsedUrl = new URL(articleUrl); } catch { throw new Error('公众号文章链接格式不正确'); }
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.hostname !== 'mp.weixin.qq.com' ||
    !/^\/s(?:\/|$)/.test(parsedUrl.pathname)
  ) {
    throw new Error('只支持 https://mp.weixin.qq.com/s/... 格式的公众号文章链接');
  }

  // Bound article-page retrieval independently. The server-side tRPC client
  // allows 120 seconds for the full bridge operation. Follow only same-host HTTPS redirects:
  // article URLs are user supplied and must not become an SSRF primitive.
  const pageController = new AbortController();
  const pageTimer = setTimeout(() => pageController.abort(), 12000);
  let page;
  let pageUrl = parsedUrl;
  let html = '';
  try {
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      page = await fetch(pageUrl, {
        headers: { 'User-Agent': UA },
        redirect: 'manual',
        signal: pageController.signal,
      });

      if (page.status >= 300 && page.status < 400) {
        const location = page.headers.get('location');
        if (!location) throw new Error('公众号文章跳转缺少目标地址');
        const nextUrl = new URL(location, pageUrl);
        if (
          nextUrl.protocol !== 'https:' ||
          nextUrl.hostname !== 'mp.weixin.qq.com'
        ) {
          throw new Error('公众号文章链接跳转到了不受支持的域名');
        }
        pageUrl = nextUrl;
        continue;
      }

      html = await page.text();
      break;
    }
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error('读取公众号文章超时，请稍后重试');
    }
    throw error;
  } finally {
    clearTimeout(pageTimer);
  }

  if (!page || (page.status >= 300 && page.status < 400)) {
    throw new Error('公众号文章跳转次数过多');
  }
  if (!page.ok) throw new Error('无法读取公众号文章链接（HTTP ' + page.status + '）');
  let biz = '';
  try { biz = new URL(page.url || articleUrl).searchParams.get('__biz') || ''; } catch {}
  if (!biz) biz = (html.match(/__biz=([A-Za-z0-9+/_=-]+)/) || [])[1] || '';
  const directId = (html.match(/MP_WXS_\d+/) || [])[0] || '';
  const numericId = directId ? directId.slice('MP_WXS_'.length) : decodeBiz(biz);
  if (!numericId) throw new Error('无法从文章链接解析公众号标识，请确认这是 mp.weixin.qq.com 的公众号文章链接');
  const mpId = 'MP_WXS_' + numericId;
  const epoch = accountEpoch(accountId);
  const refreshed = await refreshAccountCookie(cookie, accountId, epoch);
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const jar = jarFromString(refreshed);
  const info = await authenticatedJson(
    BASE + '/web/book/info?bookId=' + encodeURIComponent(mpId),
    jar,
    {},
    accountId,
    epoch,
  ).catch((error) => {
    const status = Number(error && error.status || 0);
    const code = Number(error && error.wereadCode || 0);
    if (status === 401 || status === 429 || [401, 429, -2012, -2010, -2041].includes(code)) {
      throw error;
    }
    return {};
  });
  const book = info.bookInfo || info.book || info;
  const name = book.title || book.name || meta(html, 'og:site_name') || meta(html, 'author') || '微信公众号';
  const cover = book.cover || book.coverUrl || meta(html, 'og:image');
  const intro = book.intro || book.description || meta(html, 'og:description') || '';
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  rememberAccountCookie(accountId, jar, epoch);
  return {
    data: [{ id: mpId, cover, name, intro, updateTime: Math.floor(Date.now() / 1000) }],
    cookie: cookieString(jar),
  };
}
async function getArticles(mpId, page, cookie, accountId) {
  const epoch = accountEpoch(accountId);
  const refreshed = await refreshAccountCookie(cookie, accountId, epoch);
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const jar = jarFromString(refreshed);
  const offset = Math.max(0, (page - 1) * 20);
  const data = await authenticatedJson(
    BASE + '/web/mp/articles?bookId=' + encodeURIComponent(mpId) + '&offset=' + offset,
    jar,
    {},
    accountId,
    epoch,
  );
  const articles = [];
  for (const group of (data.reviews || [])) {
    for (const sub of (group.subReviews || [])) {
      const review = sub.review || {};
      const mp = review.mpInfo || {};
      const reviewId = review.reviewId || sub.reviewId || '';
      if (!reviewId) continue;
      const token = String(mp.originalId || reviewId.split('_').slice(-1)[0] || '').replace(/~/g, '_');
      let publishTime = Number(mp.time || review.createTime || group.createTime || 0);
      if (publishTime > 1e12) publishTime = Math.floor(publishTime / 1000);
      articles.push({
        id: token,
        title: mp.title || review.title || '',
        picUrl: mp.pic_url || mp.picUrl || '',
        publishTime,
      });
    }
  }
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  rememberAccountCookie(accountId, jar, epoch);
  return { data: articles, cookie: cookieString(jar) };
}
const DEVICE_FINGERPRINT_FILE = process.env.WECHAT2RSS_FINGERPRINT_FILE || '/app/data/device_fingerprint';

function getDeviceFingerprint() {
  try {
    const existing = readFileSync(DEVICE_FINGERPRINT_FILE, 'utf8').trim();
    if (/^\d{1,10}$/.test(existing) && Number(existing) <= 0xffffffff) {
      return existing;
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }

  // WeRead's QR-login flow binds the login session to a stable browser
  // fingerprint cookie. Keep one random unsigned 32-bit decimal identity per
  // installation, not per QR attempt or account.
  const fingerprint = String(randomBytes(4).readUInt32BE(0));
  mkdirSync(dirname(DEVICE_FINGERPRINT_FILE), { recursive: true });
  writeFileSync(DEVICE_FINGERPRINT_FILE, fingerprint, { encoding: 'utf8', mode: 0o600 });
  return fingerprint;
}

async function createLogin() {
  // QR polling stops when the user closes the dialog or the UI countdown ends.
  // Reclaim abandoned sessions when a new login flow is started.
  const now = Date.now();
  for (const [sessionId, session] of loginSessions) {
    if (now - session.createdAt > 10 * 60 * 1000) {
      loginSessions.delete(sessionId);
    }
  }

  const jar = new Map();
  jar.set('wr_fp', getDeviceFingerprint());
  const response = await request(BASE + '/api/auth/getLoginUid', {}, jar);
  const data = await jsonResponse(response);
  const uid = data.uid || (data.data && data.data.uid);
  if (!uid) throw new Error('微信读书未返回扫码 UID');
  const uuid = randomUUID();
  loginSessions.set(uuid, { uid: String(uid), jar, createdAt: Date.now() });
  return { uuid, scanUrl: BASE + '/web/confirm?uid=' + encodeURIComponent(uid) };
}
async function pollLogin(uuid) {
  const session = loginSessions.get(uuid);
  if (!session) return { message: '二维码已过期，请重新获取' };
  if (Date.now() - session.createdAt > 10 * 60 * 1000) {
    loginSessions.delete(uuid);
    return { message: '二维码已过期，请重新获取' };
  }

  let stage = 'getLoginInfo_request';
  try {
    const url = BASE + '/api/auth/getLoginInfo?uid=' + encodeURIComponent(session.uid) + '&otp=';
    const response = await request(url, {}, session.jar, 75000);
    stage = 'getLoginInfo_response';
    const data = await jsonResponse(response, { stage, jar: session.jar });
    const inner = data.data && typeof data.data === 'object' ? data.data : {};
    if (!(data.succeed || inner.succeed)) {
      const code = data.logicCode ?? inner.logicCode;
      if (code === 'NEED_OTP') return { message: '微信读书要求验证码验证，当前流程暂不支持，请稍后重试' };
      if (code && code !== 'LOGIN_TIMEOUT' && code !== 0 && code !== 1) {
        return { message: '扫码登录状态异常：' + String(code) };
      }
      return {};
    }

    stage = 'credential_extract';
    const rawVid = data.webLoginVid ?? data.vid ?? data.userVid ??
      inner.webLoginVid ?? inner.vid ?? inner.userVid ?? '';
    const vid = String(rawVid);
    loginDiagnostic(stage, {
      vidPresent: Boolean(vid),
      vidType: typeof rawVid,
      vidIsNumeric: typeof rawVid === 'number' || /^\d+$/.test(vid),
      cookieNames: cookieNames(session.jar),
    });
    if (!vid) throw new Error('扫码成功，但微信读书未返回用户 ID');
    session.jar.set('wr_vid', vid);

    // The Web profile request is part of the login handshake: WeRead may add
    // account/profile cookies only after this request. Do it before checking
    // the final cookie set or attempting renewal.
    stage = 'user_profile';
    const userResponse = await request(
      BASE + '/web/user?userVid=' + encodeURIComponent(vid),
      {},
      session.jar,
    );
    let username = vid;
    let user = {};
    if (userResponse.ok) {
      user = await userResponse.json().catch(() => ({}));
      username = user.name || user.nickName || user.userName || user.username || vid;
    } else {
      const error = new Error('微信读书用户会话初始化失败（HTTP ' + userResponse.status + '）');
      error.status = userResponse.status;
      throw error;
    }
    loginDiagnostic(stage, {
      httpStatus: userResponse.status,
      responseKeys: Object.keys(user || {}).sort(),
      cookieNames: cookieNames(session.jar),
    });

    stage = 'cookie_check';
    const requiredCookies = ['wr_fp', 'wr_vid', 'wr_skey', 'wr_rt'];
    const missingCookies = requiredCookies.filter((name) => !session.jar.has(name) || !session.jar.get(name));
    loginDiagnostic(stage, {
      requiredCookies,
      missingCookies,
      cookieNames: cookieNames(session.jar),
    });
    if (missingCookies.length) {
      const error = new Error('扫码已确认，但网页登录凭证不完整，缺少：' + missingCookies.join(', ') + '。请重新扫码；若持续出现，请提供脱敏诊断日志。');
      error.status = 401;
      throw error;
    }

    stage = 'renewal';
    await renewJar(session.jar);
    loginDiagnostic(stage, { result: 'ok', cookieNames: cookieNames(session.jar) });

    stage = 'verify_shelf';
    await verifyJar(session.jar);
    loginDiagnostic(stage, { result: 'ok', cookieNames: cookieNames(session.jar) });

    const cookie = cookieString(session.jar);
    loginSessions.delete(uuid);
    return { vid, token: cookie, username };
  } catch (error) {
    if (!error.loginStage) error.loginStage = stage;
    loginDiagnostic(stage, {
      result: 'failed',
      httpStatus: Number(error.status || 0) || null,
      errorCode: Number(error.wereadCode || 0) || null,
      cookieNames: cookieNames(session.jar),
    });
    throw error;
  }
}
async function parseBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}
function send(res, status, data, cookie) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (cookie) h['x-wechat2rss-cookie'] = encodeURIComponent(cookie);
  res.writeHead(status, h);
  res.end(JSON.stringify(data));
}
function authError(error) {
  const status = Number(error.status || 0);
  const code = Number(error.wereadCode || 0);
  if (status === 401 || code === -2012 || code === -2010 || code === -2013 || code === -2041 || code === 401) {
    error.message = 'WeReadError401: ' + error.message;
    return 401;
  }
  if (status === 429 || code === 429) {
    error.message = 'WeReadError429: ' + error.message;
    return 429;
  }
  return 502;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  try {
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && url.pathname === '/api/v2/internal/accounts/invalidate') {
      const remoteAddress = String(req.socket.remoteAddress || '');
      const isLoopback = remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
      if (!isLoopback) return send(res, 403, { message: '仅允许本机调用' });
      const id = String(req.headers.xid || '').trim();
      if (!id) return send(res, 400, { message: '缺少账号 ID' });
      invalidateAccountSession(id);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/v2/login/platform') {
      return send(res, 200, await createLogin());
    }
    const loginMatch = url.pathname.match(/^\/api\/v2\/login\/platform\/([^/]+)$/);
    if (req.method === 'GET' && loginMatch) {
      try { return send(res, 200, await pollLogin(decodeURIComponent(loginMatch[1]))); }
      catch (error) {
        const status = authError(error);
        console.error('[WeChat2RSS] login poll failed (' + status + ', stage=' + String(error.loginStage || 'unknown') + '): ' + error.message);
        return send(res, status, { message: error.message });
      }
    }
    const accountId = String(req.headers.xid || '');
    const cookie = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!accountId || !cookie) return send(res, 401, { message: '缺少账号 Cookie' });
    if (req.method === 'POST' && url.pathname === '/api/v2/platform/wxs2mp') {
      const body = await parseBody(req);
      const result = await getMpInfo(String(body.url || ''), cookie, accountId);
      return send(res, 200, result.data, result.cookie);
    }
    const articlesMatch = url.pathname.match(/^\/api\/v2\/platform\/mps\/([^/]+)\/articles$/);
    if (req.method === 'GET' && articlesMatch) {
      const result = await getArticles(decodeURIComponent(articlesMatch[1]), Math.max(1, Number(url.searchParams.get('page') || 1)), cookie, accountId);
      return send(res, 200, result.data, result.cookie);
    }
    return send(res, 404, { message: 'Not found' });
  } catch (error) {
    const status = authError(error);
    console.error('[WeChat2RSS] ' + req.method + ' ' + url.pathname + ' failed (HTTP ' + Number(error.status || status) + ', WeRead code ' + Number(error.wereadCode || 0) + '): ' + error.message);
    return send(res, status, { message: error.message });
  }
});
server.listen(PORT, HOST, () => {
  console.log('[WeChat2RSS] direct WeRead bridge listening on ' + HOST + ':' + PORT);
});
