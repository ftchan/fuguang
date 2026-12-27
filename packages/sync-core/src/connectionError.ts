/** Translate native fetch causes without dropping the diagnostic or displaying request secrets. */
export function connectionError(error: unknown, address: string, sensitive: string[] = []) {
  const parts: string[] = [], seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; current != null && depth < 6 && !seen.has(current); depth++) {
    seen.add(current);
    if (typeof current === 'string') { parts.push(current); break; }
    if (typeof current !== 'object') break;
    const item = current as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
    parts.push(...[item.name, item.code, item.message].filter((value): value is string => typeof value === 'string'));
    current = item.cause;
  }
  const raw = [...new Set(parts)].join(' | ');
  const reason = /ENOTFOUND|EAI_AGAIN|UnknownHost|Unable to resolve host|nodename nor servname|name resolution/i.test(raw) ? '域名解析失败：请核对 Endpoint；虚拟主机式还需确保 Bucket 子域名可解析'
    : /CertificateExpired|certificate has expired|CERT_HAS_EXPIRED|certificate.*expired|CertificateNotYetValid/i.test(raw) ? 'HTTPS 证书已过期或尚未生效，请检查服务端证书和设备时间'
    : /hostname.*not verified|hostname.*mismatch|ERR_TLS_CERT_ALTNAME_INVALID|No subject alternative|does not match.*certificate/i.test(raw) ? 'HTTPS 证书与请求域名不匹配，请检查 Endpoint 和寻址方式'
    : /CertPathValidator|Trust anchor|unable to find valid certification|SELF_SIGNED|UNABLE_TO_VERIFY|CERT_AUTHORITY_INVALID/i.test(raw) ? 'HTTPS 证书不受信任或证书链不完整，请检查服务端证书'
    : /SSLHandshake|SSLProtocol|TLS|SSLException|certificate/i.test(raw) ? 'HTTPS 安全握手失败，底层详情见下方'
    : /CLEARTEXT.*not permitted|cleartext.*not allowed/i.test(raw) ? '系统拒绝明文 HTTP 连接，请使用 HTTPS 或检查服务地址的协议配置'
    : /ECONNREFUSED|connection refused/i.test(raw) ? '服务器拒绝连接：请检查 Endpoint 端口及服务是否启动'
    : /ETIMEDOUT|SocketTimeout|connect timed out|connection timed out|timeout|timed out/i.test(raw) ? '连接或读取超时：服务器未在允许时间内响应'
    : /ECONNRESET|connection reset|socket hang up|unexpected end of stream/i.test(raw) ? '连接被服务端或中间网络设备中断'
    : /ENETUNREACH|EHOSTUNREACH|No route to host|Network is unreachable/i.test(raw) ? '无法到达服务器地址：请检查当前网络、路由或 VPN'
    : /redirect/i.test(raw) ? '服务返回重定向：请核对 Endpoint 和 Region，填写最终服务地址'
    : '系统未提供可识别的连接原因，底层返回如下；目前无法确定是域名、证书还是网络配置问题';
  return new Error(`${reason}\n请求地址：${new URL(address).origin}\n底层返回：${redactConnectionDetail(raw || '未提供错误详情', sensitive)}`);
}
export function redactConnectionDetail(text: string, sensitive: string[]) {
  let safe = text;
  for (const value of [...sensitive].filter(Boolean).sort((a, b) => b.length - a.length)) {
    safe = safe.split(value).join('[已隐藏]');
    safe = safe.split(encodeURIComponent(value)).join('[已隐藏]');
  }
  return safe.replace(/https?:\/\/[^\s<>"']+/gi, value => { try { return new URL(value).origin; } catch { return '[地址已隐藏]'; } })
    .replace(/(Credential|Signature|Authorization|x-amz-security-token)\s*[=:]\s*[^\s|]+/gi, '$1=[已隐藏]')
    .replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 800);
}
