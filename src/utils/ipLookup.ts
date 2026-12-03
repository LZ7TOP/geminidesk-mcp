import { IP2Region } from 'ip2region/node';

export interface IpGeoInfo {
  ip: string;
  country: string;
  countryCode: string;
  province: string;
  city: string;
  isp: string;
  regionRaw: string;
  summary: string;
  isLoopback: boolean;
  isPrivate: boolean;
}

const MAX_CACHE_ENTRIES = 1024;
const lookupCache = new Map<string, IpGeoInfo>();
let searcherInstance: InstanceType<typeof IP2Region> | null = null;
let searcherInitFailed = false;

function getSearcher(): InstanceType<typeof IP2Region> | null {
  if (searcherInstance) return searcherInstance;
  if (searcherInitFailed) return null;
  try {
    searcherInstance = new IP2Region();
    return searcherInstance;
  } catch {
    searcherInitFailed = true;
    return null;
  }
}

export function normalizeIpAddress(rawIp: string): string {
  let ip = (rawIp || '').trim();
  if (!ip) return '';
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']'));
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const ipv4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  if (ipv4PortMatch) {
    ip = ipv4PortMatch[1];
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx > 0) {
    ip = ip.slice(0, zoneIdx);
  }
  return ip;
}

function isLoopbackAddress(ip: string): boolean {
  if (!ip) return false;
  if (ip === '::1' || ip === 'localhost') return true;
  return ip.startsWith('127.');
}

function isPrivateAddress(ip: string): boolean {
  if (!ip) return false;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(ip);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function cleanPart(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed === '0' || trimmed.toLowerCase() === 'reserved') return '';
  return trimmed;
}

function cacheResult(key: string, info: IpGeoInfo): IpGeoInfo {
  lookupCache.set(key, info);
  if (lookupCache.size > MAX_CACHE_ENTRIES) {
    const oldest = lookupCache.keys().next().value;
    if (oldest !== undefined) lookupCache.delete(oldest);
  }
  return info;
}

export function lookupIpInfo(rawIp: string): IpGeoInfo {
  const ip = normalizeIpAddress(rawIp);
  if (!ip || ip === 'unknown') {
    return {
      ip: rawIp || 'unknown',
      country: '',
      countryCode: '',
      province: '',
      city: '',
      isp: '',
      regionRaw: '',
      summary: '未知来源',
      isLoopback: false,
      isPrivate: false,
    };
  }

  const cached = lookupCache.get(ip);
  if (cached) return cached;

  if (isLoopbackAddress(ip)) {
    return cacheResult(ip, {
      ip,
      country: '本机',
      countryCode: 'LOCAL',
      province: '',
      city: '',
      isp: 'Loopback',
      regionRaw: '本机回环',
      summary: '本机回环',
      isLoopback: true,
      isPrivate: true,
    });
  }

  if (isPrivateAddress(ip)) {
    return cacheResult(ip, {
      ip,
      country: '局域网',
      countryCode: 'LAN',
      province: '',
      city: '',
      isp: '内网地址',
      regionRaw: '内网地址',
      summary: '局域网 · 内网地址',
      isLoopback: false,
      isPrivate: true,
    });
  }

  const searcher = getSearcher();
  if (!searcher) {
    return cacheResult(ip, {
      ip,
      country: '',
      countryCode: '',
      province: '',
      city: '',
      isp: '',
      regionRaw: '',
      summary: '公网地址',
      isLoopback: false,
      isPrivate: false,
    });
  }

  try {
    const res = searcher.lookup(ip);
    const country = cleanPart(res?.country?.name);
    const countryCode = cleanPart(res?.country?.code);
    const province = cleanPart(res?.subdivisions?.[0]?.name);
    const city = cleanPart(res?.city?.name);
    const isp = cleanPart(res?.isp);
    const regionRaw = typeof res?.extensions?.region === 'string' ? res.extensions.region : '';

    const parts: string[] = [];
    for (const part of [country, province, city]) {
      if (part && !parts.includes(part)) {
        parts.push(part);
      }
    }
    const geoText = parts.join(' · ');
    const summary = geoText ? (isp ? `${geoText} (${isp})` : geoText) : isp || '公网地址';

    return cacheResult(ip, {
      ip,
      country,
      countryCode,
      province,
      city,
      isp,
      regionRaw,
      summary,
      isLoopback: false,
      isPrivate: false,
    });
  } catch {
    return cacheResult(ip, {
      ip,
      country: '',
      countryCode: '',
      province: '',
      city: '',
      isp: '',
      regionRaw: '',
      summary: '公网地址',
      isLoopback: false,
      isPrivate: false,
    });
  }
}
