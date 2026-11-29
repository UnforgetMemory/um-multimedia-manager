/**
 * 请求 Host 白名单（本地无鉴权服务的浏览器侧边界）。
 *
 * 背景：server 默认只绑回环，但**同机浏览器里的任意网页**都能向 `127.0.0.1` 发请求。
 * Content-Type 闸门挡的是「跨站简单请求」；DNS rebinding 下攻击者域名解析到回环后，
 * 浏览器会认为请求同源（Host 是攻击者域名，且可带 `application/json`），所以还需要
 * 校验 Host：**只接受本机回环别名或显式配置的绑定主机**。
 *
 * 纪律：
 * - 只认 Host，不信任 `Forwarded` / `X-Forwarded-Host`（客户端可伪造）；
 * - 不按端口收紧：Vite dev 代理 `changeOrigin: false` 会保留浏览器访问端口；
 * - 通配绑定（`0.0.0.0` / `::` / `*`）不可作为 Host 名，不加入白名单；
 * - IPv6 字面量在 Host 中必须带方括号（RFC 9110），裸 IPv6 视为畸形。
 */

/** 回环访问的固定别名（端口不限）。 */
export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);

const WILDCARD_HOSTS = new Set(['0.0.0.0', '::', '[::]', '*', '']);

/** 地址归一化：去方括号、`::ffff:` 前缀，小写；通配/空 → null。 */
function normalizeAddress(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  let value = raw.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  if (value.startsWith('::ffff:')) value = value.slice('::ffff:'.length);
  if (WILDCARD_HOSTS.has(value)) return null;
  return value;
}

/**
 * 解析 Host 头 → hostname（小写、去端口、IPv6 去方括号）。
 * 空、空白、控制字符、路径/用户信息字符、非法端口、裸 IPv6 一律返回 null。
 */
export function normalizeHostname(raw: string): string | null {
  const value = raw.trim();
  if (value === '' || /[\s\u0000-\u001f\u007f/\\?#@,]/.test(value)) return null;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return null;
    const literal = value.slice(1, end).toLowerCase();
    const rest = value.slice(end + 1);
    if (rest !== '' && !/^:[0-9]{1,5}$/.test(rest)) return null;
    if (rest !== '') {
      const port = Number(rest.slice(1));
      if (port < 1 || port > 65535) return null;
    }
    if (!/^[0-9a-f:.]+$/.test(literal)) return null;
    return literal;
  }

  // 裸 IPv6（多个冒号）在 Host 头里不合法：IPv6 必须加方括号。
  const firstColon = value.indexOf(':');
  let hostname = value;
  if (firstColon !== -1) {
    if (firstColon !== value.lastIndexOf(':')) return null;
    const portText = value.slice(firstColon + 1);
    if (!/^[0-9]{1,5}$/.test(portText)) return null;
    const port = Number(portText);
    if (port < 1 || port > 65535) return null;
    hostname = value.slice(0, firstColon);
  }
  hostname = hostname.toLowerCase();
  if (hostname === '' || WILDCARD_HOSTS.has(hostname)) return null;
  // 主机名只允许字母数字、点、短横线、下划线（不匹配后缀伪装之外的任意字符）。
  if (!/^[a-z0-9._-]+$/.test(hostname)) return null;
  return hostname;
}

export interface HostDecision {
  allowed: boolean;
  reason?: string;
}

export interface HostCheckOptions {
  /** 服务实际绑定的主机（UMM_SERVER_HOST）。 */
  configuredHost: string;
  /** 连接的实际本地地址（req.socket.localAddress），用于显式绑定非默认回环地址的场景。 */
  localAddress?: string | null;
}

/**
 * 判断请求的 Host 是否允许。
 *
 * @param hostValues 请求中出现的全部 Host 头（重复头必须拒绝，防头混淆）
 */
export function checkRequestHost(
  hostValues: readonly string[],
  options: HostCheckOptions,
): HostDecision {
  if (hostValues.length === 0) return { allowed: false, reason: 'missing Host header' };
  if (hostValues.length > 1) return { allowed: false, reason: 'duplicate Host headers' };

  const hostname = normalizeHostname(hostValues[0] ?? '');
  if (hostname === null) return { allowed: false, reason: 'malformed Host header' };

  // Host 名等于实际连接地址：显式绑定自定义地址（如 127.0.0.2）时仍可用。
  // DNS rebinding 的 Host 是攻击者域名，不会等于 localAddress，因此不放开缺口。
  const localAddress = normalizeAddress(options.localAddress);
  if (LOOPBACK_HOSTNAMES.has(hostname) || hostname === localAddress) {
    return { allowed: true };
  }

  const configured = normalizeAddress(options.configuredHost);
  if (configured !== null && hostname === configured) return { allowed: true };

  return { allowed: false, reason: `unexpected Host: ${hostname}` };
}
