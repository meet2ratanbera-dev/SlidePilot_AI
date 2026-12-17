import { networkInterfaces } from 'node:os';

function isPrivateIpv4(ip) {
  if (!ip || typeof ip !== 'string') return false;
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('10.')) return true;
  const match = ip.match(/^172\.(\d+)\./);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function scoreInterface(name = '', ip = '') {
  const lower = name.toLowerCase();
  let score = 0;
  if (ip.startsWith('192.168.')) score += 30;
  else if (ip.startsWith('10.')) score += 20;
  else if (ip.startsWith('172.')) score += 10;

  if (/wi-?fi|wlan|wireless|en0|eth0|ethernet/i.test(lower)) score += 25;
  if (/vethernet|wsl|hyper-v|vmware|vmnet|virtualbox|vbox|virtual|docker|tailscale|zerotier|loopback|wireguard|nordlynx|proton|openvpn|hamachi|radmin|npcap|tap-?windows|utun|tun\d|bluetooth|br-/i.test(lower)) score -= 50;
  return score;
}

/**
 * Discovers reachable local IPv4 addresses on the host machine for Local Wi-Fi Mode.
 */
export function getLocalNetworkAddresses(interfacesFn = networkInterfaces) {
  const ifaces = interfacesFn() || {};
  const candidates = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    for (const entry of entries || []) {
      const family = typeof entry.family === 'string' ? entry.family : entry.family === 4 ? 'IPv4' : '';
      if (family !== 'IPv4' || entry.internal) continue;
      if (!isPrivateIpv4(entry.address)) continue;
      candidates.push({
        interfaceName: name,
        address: entry.address,
        score: scoreInterface(name, entry.address),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const uniqueIps = [];
  const seen = new Set();
  for (const c of candidates) {
    if (!seen.has(c.address)) {
      seen.add(c.address);
      uniqueIps.push(c.address);
    }
  }

  return {
    primaryLanIp: uniqueIps[0] || null,
    lanIps: uniqueIps,
    interfaces: candidates,
  };
}

/**
 * Checks if an Origin header matches an allowed static origin or an active local-network SlidePilot origin.
 */
export function isAllowedSlidePilotOrigin(
  origin,
  { allowedOrigins = [], lanIps = [], allowedPorts = [5173, 4173, 8787], allowHostedOrigins = true } = {}
) {
  if (!origin) return true;
  if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return true;

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;

    if (allowHostedOrigins && parsed.protocol === 'https:' && port === 443) {
      if (host.endsWith('.vercel.app') || host.endsWith('.onrender.com')) {
        return true;
      }
    }

    if (!allowedPorts.includes(port)) return false;
    if (host === '127.0.0.1' || host === 'localhost') return true;
    return lanIps.includes(host) || isPrivateIpv4(host);
  } catch {
    return false;
  }
}
