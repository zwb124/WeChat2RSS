#!/usr/bin/env node
import http from 'node:http';
import { URL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const HOST = process.env.BRIDGE_HOST || '127.0.0.1';
const PORT = Number(process.env.BRIDGE_PORT || 4100);
const BASE = 'https://weread.qq.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const loginSessions = new Map();
// Cache the latest cookie returned by successful account requests. This keeps
// Set-Cookie updates synchronized without inventing a separate renewal flow.
const accountCookies = new Map();
const accountEpochs = new Map();

function accountEpoch(accountId) {
  return accountEpochs.get(accountId) || 0;
}
function invalidateAccountSession(accountId) {
  accountEpochs.set(accountId, accountEpoch(accountId) + 1);
  accountCookies.delete(accountId);
}
function pruneExpiredState() {
  const now = Date.now();
  for (const [sessionId, session] of loginSessions) {
    if (now - session.createdAt > 10 * 60 * 1000) loginSessions.delete(sessionId);
  }
  for (const [accountId, cached] of accountCookies) {
    if (now - cached.updatedAt > 2 * 60 * 60 * 1000) accountCookies.delete(accountId);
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
function accountSessionChangedError() {
  const error = new Error('账号登录凭证已更新，请重新发起本次请求');
  error.status = 401;
  return error;
}
function rememberAccountCookie(accountId, jar, epoch) {
  if (accountEpoch(accountId) !== epoch) return;
  const cookie = cookieString(jar);
  if (!cookie) return;
  const previous = accountCookies.get(accountId);
  accountCookies.set(accountId, {
    sourceCookie: cookie,
    cookie,
    epoch,
    updatedAt: Date.now(),
    // Successful API calls may rotate cookies too. Preserve the separate
    // homepage keep-alive clock so frequent feed requests do not suppress it.
    lastRefreshAttemptAt: previous && previous.epoch === epoch
      ? previous.lastRefreshAttemptAt || 0
      : 0,
  });
}
function cookieForAccount(cookie, accountId, epoch = accountEpoch(accountId)) {
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const cached = accountCookies.get(accountId);
  if (cached && cached.epoch === epoch && cached.sourceCookie === cookie) {
    return cached.cookie;
  }
  return cookie;
}
async function refreshAccountCookie(cookie, accountId, expectedEpoch = accountEpoch(accountId)) {
  if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();

  const currentCookie = cookieForAccount(cookie, accountId, expectedEpoch);
  const previous = accountCookies.get(accountId);
  const lastAttempt = previous && previous.epoch === expectedEpoch
    ? Number(previous.lastRefreshAttemptAt || 0)
    : 0;
  const now = Date.now();

  // WeRead's web homepage has historically renewed wr_skey through Set-Cookie.
  // Refresh at most every 45 minutes; never call the undocumented renewal CGI.
  if (lastAttempt && now - lastAttempt < 45 * 60 * 1000) return currentCookie;

  const jar = jarFromString(currentCookie);
  const before = new Map(jar);
  try {
    const response = await request(
      BASE + '/',
      {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      },
      jar,
      15000,
    );
    // The homepage body is not needed; release it promptly after reading headers.
    await response.body?.cancel().catch(() => {});
    const refreshedCookie = cookieString(jar) || currentCookie;
    const changedNames = Array.from(new Set([...before.keys(), ...jar.keys()]))
      .filter((name) => before.get(name) !== jar.get(name))
      .sort();

    if (!response.ok) {
      console.warn('[WeChat2RSS] session keep-alive returned HTTP ' + response.status +
        '; retaining current cookie and continuing with the account API request');
    } else if (changedNames.length) {
      console.info('[WeChat2RSS] session keep-alive updated cookie fields ' +
        JSON.stringify(changedNames));
    } else {
      console.info('[WeChat2RSS] session keep-alive completed; WeRead did not rotate cookies');
    }

    if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();
    accountCookies.set(accountId, {
      sourceCookie: cookie,
      cookie: refreshedCookie,
      epoch: expectedEpoch,
      updatedAt: now,
      lastRefreshAttemptAt: now,
    });
    return refreshedCookie;
  } catch (error) {
    if (error && error.status === 401) throw error;
    console.warn('[WeChat2RSS] session keep-alive failed; retaining current cookie: ' +
      String(error && error.message || error));
    if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();
    accountCookies.set(accountId, {
      sourceCookie: cookie,
      cookie: currentCookie,
      epoch: expectedEpoch,
      updatedAt: now,
      lastRefreshAttemptAt: now,
    });
    return currentCookie;
  }
}
async function authenticatedJson(url, jar, options, accountId, expectedEpoch = accountEpoch(accountId)) {
  const response = await request(url, options || {}, jar);
  try {
    return await jsonResponse(response);
  } catch (error) {
    const code = Number(error && error.wereadCode || 0);
    const status = Number(error && error.status || 0);
    // -2041 is WeRead's verification-required response, not an expired
    // session. Keep the account enabled and surface an actionable challenge.
    if (code === -2041) {
      const verification = new Error('微信读书要求进行安全验证（-2041），请先在微信读书客户端完成验证，再重新同步；账号不会因此被禁用。');
      verification.status = 403;
      verification.wereadCode = code;
      verification.loginStage = 'verification_required';
      throw verification;
    }
    const expired = status === 401 || [401, -2012, -2010, -2013].includes(code);
    if (!expired) throw error;
    if (accountEpoch(accountId) !== expectedEpoch) throw accountSessionChangedError();

    // The reference client does not attempt an undocumented cookie renewal
    // after an authentication rejection. Ask for a fresh QR login instead
    // of retrying the same rejected session and producing repeated 401s.
    const auth = new Error('微信读书登录凭证已失效，请重新扫码登录（上游拒绝当前 Web 会话）');
    auth.status = 401;
    auth.wereadCode = code || error.wereadCode || 0;
    auth.loginStage = 'authenticated_request';
    throw auth;
  }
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
function normalizeBiz(value) {
  let candidate = String(value || '').trim();
  candidate = candidate
    .replace(/&amp;/gi, '&')
    .replace(/&#x3d;/gi, '=')
    .replace(/&#61;/g, '=')
    .replace(/\\u003d/gi, '=')
    .replace(/\\x3d/gi, '=');
  try { candidate = decodeURIComponent(candidate); } catch {}
  return candidate.replace(/^["']|["']$/g, '').split(/[&#"'\\s<>]/, 1)[0];
}
function extractBizFromHtml(html) {
  const source = String(html || '');
  // WeChat article pages have used several equivalent encodings over time:
  // URL query strings, JSON payloads, inline JS variables and escaped strings.
  const patterns = [
    /(?:[?&]|&amp;|\u0026)__biz(?:=|%3d|\u003d|\x3d)([A-Za-z0-9+/_=%-]+)/i,
    /["']__biz["']\s*:\s*["']([^"']+)["']/i,
    /(?:window\s*\.\s*)?\bbiz\s*[:=]\s*["']([^"']+)["']/i,
    /["']biz["']\s*,\s*["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match && match[1]) {
      const value = normalizeBiz(match[1]);
      if (value) return value;
    }
  }

  // Canonical/OpenGraph URLs sometimes carry __biz even when the outer
  // article URL does not. Extract only the URL-valued metadata attributes.
  const metaUrls = [
    /<meta[^>]+(?:property|name)=["'](?:og:url|twitter:url)["'][^>]+content=["']([^"']+)["']/ig,
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/ig,
  ];
  for (const pattern of metaUrls) {
    let match;
    while ((match = pattern.exec(source))) {
      try {
        const candidate = new URL(match[1].replace(/&amp;/g, '&'), 'https://mp.weixin.qq.com');
        const value = candidate.searchParams.get('__biz');
        if (value) return normalizeBiz(value);
      } catch {}
    }
  }
  return '';
}
function describeArticlePage(html, response, finalUrl) {
  const source = String(html || '');
  const title = (source.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const cleanTitle = title.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const challenge = /环境异常|访问过于频繁|操作频繁|验证|验证码|禁止访问|系统繁忙|请在微信客户端打开|请使用微信打开|访问被拒绝/i.test(source);
  return {
    httpStatus: response && response.status || 0,
    finalPath: (() => { try { const u = new URL(finalUrl); return u.pathname.slice(0, 120); } catch { return ''; } })(),
    htmlLength: source.length,
    title: cleanTitle,
    hasBiz: /__biz|\bbiz\s*[:=]/i.test(source),
    hasMpWxsId: /MP_WXS_\d+/i.test(source),
    hasArticleBody: /id=["']js_content["']|class=["'][^"']*rich_media_content/i.test(source),
    looksLikeChallenge: challenge,
  };
}
function decodeBiz(value) {
  const normalized = normalizeBiz(value);
  if (/^\d+$/.test(normalized)) return normalized;
  const candidates = [normalized, normalized.replace(/-/g, '+').replace(/_/g, '/')];
  for (let candidate of candidates) {
    try {
      candidate = candidate.replace(/[^A-Za-z0-9+/=]/g, '');
      if (!candidate) continue;
      candidate += '='.repeat((4 - candidate.length % 4) % 4);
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
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7',
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
          'Referer': 'https://mp.weixin.qq.com/',
        },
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
  // Prefer the original share URL: WeChat may redirect a short /s/ link
  // to a canonical page whose query string no longer contains __biz.
  let biz = parsedUrl.searchParams.get('__biz') || '';
  if (!biz) {
    try { biz = new URL(page.url || articleUrl).searchParams.get('__biz') || ''; } catch {}
  }
  if (!biz) biz = extractBizFromHtml(html);
  const directId = (html.match(/MP_WXS_\\d+/) || (articleUrl.match(/MP_WXS_\\d+/) || []))[0] || '';
  const numericId = directId ? directId.slice('MP_WXS_'.length) : decodeBiz(biz);
  if (!numericId) {
    const pageDiagnostic = describeArticlePage(html, page, page.url || pageUrl.href);
    console.warn('[WeChat2RSS] article page diagnostic', JSON.stringify(pageDiagnostic));
    const error = new Error(
      biz
        ? '已读取公众号文章，但无法将 __biz 标识转换为微信读书公众号 ID；请检查服务日志中的 article page diagnostic'
        : pageDiagnostic.looksLikeChallenge
          ? '微信返回了访问验证页面，未能读取公众号文章；请稍后重试或检查 Mac mini 的网络出口'
          : !pageDiagnostic.hasArticleBody && pageDiagnostic.htmlLength < 12000
            ? '微信返回的内容不像完整公众号文章页面；请检查服务日志中的 article page diagnostic'
            : '已读取公众号文章页面，但暂未识别到公众号标识；请检查服务日志中的 article page diagnostic',
    );
    error.loginStage = 'wxs2mp_identifier';
    throw error;
  }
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
function normalizePublishTime(value) {
  if (value == null || value === '') return 0;
  let timestamp;
  if (typeof value === 'number' || /^\d+(?:\.\d+)?$/.test(String(value).trim())) {
    timestamp = Number(value);
  } else {
    timestamp = Date.parse(String(value));
    if (!Number.isFinite(timestamp)) return 0;
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 0;
  if (timestamp >= 1e14) timestamp = Math.floor(timestamp / 1e6);
  else if (timestamp >= 1e12) timestamp = Math.floor(timestamp / 1e3);
  return Math.floor(timestamp);
}
function extractArticlePublishTime(mp, review, sub, group) {
  const candidates = [
    mp.time, mp.publishTime, mp.publish_time, mp.pubTime, mp.pub_time,
    mp.createTime, mp.create_time, mp.timestamp, mp.updateTime,
    review.publishTime, review.publish_time, review.pubTime, review.time,
    review.createTime, review.create_time, review.timestamp,
    sub.publishTime, sub.publish_time, sub.time, sub.createTime,
    group.publishTime, group.publish_time, group.time, group.createTime,
  ];
  for (const candidate of candidates) {
    const timestamp = normalizePublishTime(candidate);
    if (timestamp > 0) return timestamp;
  }
  return 0;
}

async function getArticles(mpId, page, cookie, accountId) {
  const epoch = accountEpoch(accountId);
  const refreshed = await refreshAccountCookie(cookie, accountId, epoch);
  if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
  const jar = jarFromString(refreshed);
  const offset = Math.max(0, (page - 1) * 20);
  let data;
  try {
    data = await authenticatedJson(
      BASE + '/web/mp/articles?bookId=' + encodeURIComponent(mpId) + '&offset=' + offset,
      jar,
      {},
      accountId,
      epoch,
    );
  } catch (error) {
    const code = Number(error && error.wereadCode || 0);
    if (code !== -2041 || page !== 1 || offset !== 0) throw error;

    // Some WeRead sessions can no longer use the historical article-list
    // endpoint (-2041), while the dedicated cover endpoint still returns the
    // latest article. Fall back only on the first page; if cover is also
    // rejected, propagate that error as a genuine account/security challenge.
    loginDiagnostic('article_list_fallback', {
      reason: 'webauth_mp_articles_-2041',
      endpoint: '/api/mp/cover',
      accountIdPresent: Boolean(accountId),
    });
    data = await authenticatedJson(
      BASE + '/api/mp/cover?bookId=' + encodeURIComponent(mpId),
      jar,
      {},
      accountId,
      epoch,
    );
    const reviewId = String(data.reviewId || '').trim();
    if (!reviewId) {
      const empty = new Error('微信读书备用接口没有返回最新文章；该公众号可能尚无可读取的文章。');
      empty.status = 404;
      throw empty;
    }
    const prefix = mpId + '_';
    const token = (reviewId.startsWith(prefix) ? reviewId.slice(prefix.length) : reviewId.split('_').slice(-1)[0]).replace(/~/g, '_');
    const publishTime = extractArticlePublishTime(data, data, data, data);
    const articles = [{
      id: token,
      title: String(data.title || ''),
      picUrl: String(data.pic || data.cover || ''),
      publishTime: publishTime > 1e12 ? Math.floor(publishTime / 1000) : publishTime,
      reviewId,
      digest: String(data.digest || ''),
      latestOnly: true,
    }];
    if (accountEpoch(accountId) !== epoch) throw accountSessionChangedError();
    rememberAccountCookie(accountId, jar, epoch);
    loginDiagnostic('article_list_fallback_result', {
      result: 'ok',
      articleCount: 1,
      latestOnly: true,
    });
    return { data: articles, cookie: cookieString(jar) };
  }

  const articles = [];
  for (const group of (data.reviews || [])) {
    for (const sub of (group.subReviews || [])) {
      const review = sub.review || {};
      const mp = review.mpInfo || {};
      const reviewId = review.reviewId || sub.reviewId || '';
      if (!reviewId) continue;
      const token = String(mp.originalId || reviewId.split('_').slice(-1)[0] || '').replace(/~/g, '_');
      const publishTime = extractArticlePublishTime(mp, review, sub, group);
      articles.push({
        id: token,
        title: mp.title || review.title || '',
        picUrl: mp.pic_url || mp.picUrl || '',
        publishTime,
      });
    }
  }
  const missingPublishTimeCount = articles.filter((article) => !article.publishTime).length;
  if (missingPublishTimeCount) {
    loginDiagnostic('article_publish_time_summary', {
      articleCount: articles.length,
      missingPublishTimeCount,
      mpInfoFields: Object.keys((data.reviews || [])[0]?.subReviews?.[0]?.review?.mpInfo || {}).sort(),
      reviewFields: Object.keys((data.reviews || [])[0]?.subReviews?.[0]?.review || {}).sort(),
    });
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
    // Match the maintained reference client: credentials come from the
    // cookies set by getLoginInfo, not from a synthesized vid or a later
    // profile/renewal request. Preserve every cookie, including optional
    // wr_rt, wr_ql, wr_fp and any future cookies returned by WeRead.
    const vid = String(session.jar.get('wr_vid') || '');
    const rawVid = data.webLoginVid ?? data.vid ?? data.userVid ??
      inner.webLoginVid ?? inner.vid ?? inner.userVid ?? '';
    loginDiagnostic(stage, {
      vidCookiePresent: Boolean(vid),
      responseVidPresent: rawVid !== '' && rawVid != null,
      responseVidType: typeof rawVid,
      cookieNames: cookieNames(session.jar),
    });

    stage = 'cookie_check';
    const requiredCookies = ['wr_vid', 'wr_skey'];
    const missingCookies = requiredCookies.filter((name) => !session.jar.has(name) || !session.jar.get(name));
    const optionalCookies = ['wr_rt', 'wr_ql', 'wr_fp'];
    loginDiagnostic(stage, {
      requiredCookies,
      missingCookies,
      optionalCookiesPresent: optionalCookies.filter((name) => Boolean(session.jar.get(name))),
      cookieNames: cookieNames(session.jar),
    });
    if (missingCookies.length) {
      const error = new Error('扫码已确认，但微信读书没有签发完整网页会话，缺少：' + missingCookies.join(', ') + '。请重新扫码；若持续出现，请提供脱敏诊断日志。');
      error.status = 401;
      throw error;
    }

    // Do not call /web/user, /web/login/renewal or /web/shelf/sync here.
    // The reference QR flow treats the issued wr_vid + wr_skey pair as the
    // login result and persists the entire cookie jar unchanged.
    const cookie = cookieString(session.jar);
    if (!cookie) throw new Error('微信读书扫码成功，但没有可保存的登录 Cookie');
    loginSessions.delete(uuid);
    loginDiagnostic('login_complete', {
      result: 'ok',
      cookieNames: cookieNames(session.jar),
      optionalCookiesPresent: optionalCookies.filter((name) => Boolean(session.jar.get(name))),
    });
    return { vid, token: cookie, username: vid };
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
  if (code === -2041) {
    error.message = 'WeReadErrorVerification: ' + error.message;
    return 403;
  }
  if (status === 401 || code === -2012 || code === -2010 || code === -2013 || code === 401) {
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
