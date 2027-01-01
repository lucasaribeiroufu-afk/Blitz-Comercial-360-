import net from 'node:net';
export function publicIp(ip) {
  if (net.isIP(ip) === 4) {
    const [a,b] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)));
  }
  // Reject mapped IPv4 and all non-global IPv6, including loopback, ULA and link-local.
  return net.isIP(ip) === 6 && /^2[0-9a-f]{3}:/i.test(ip);
}
