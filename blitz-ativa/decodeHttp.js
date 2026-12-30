// Decode source bytes once, before HTML extraction. Never repair already-decoded
// mojibake heuristically: the origin's declared encoding wins, and JSON is UTF-8.
const htmlType = /^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i;
const jsonType = /^application\/(?:json|[^;]+\+json)(?:\s*;|$)/i;
const charset = value => /(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(value || '')?.slice(1).find(Boolean)?.trim();
function htmlCharset(bytes) {
  // Only inspect the bounded ASCII-compatible prefix; ignore commented declarations.
  const prefix = bytes.subarray(0, 1024).toString('latin1').replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  for (const match of prefix.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map();
    for (const m of match[0].slice(5,-1).matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)) {
      if (!attrs.has(m[1].toLowerCase())) attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
    }
    const explicit = attrs.get('charset');
    if (explicit) return explicit.trim();
    if (attrs.get('http-equiv')?.toLowerCase() === 'content-type') {
      const legacy = charset(attrs.get('content'));
      if (legacy) return legacy;
    }
  }
  return undefined;
}
function strict(bytes, label) {
  try { return new TextDecoder(label, {fatal:true}).decode(bytes); }
  catch { throw Error('Codificação de texto inválida ou não suportada.'); }
}
export function decodeHttpBody(bytes, contentType = '') {
  if (!Buffer.isBuffer(bytes)) throw TypeError('Expected response bytes');
  if (jsonType.test(contentType)) return strict(bytes,'utf-8');
  if (bytes[0]===0xef && bytes[1]===0xbb && bytes[2]===0xbf) return strict(bytes,'utf-8');
  if (bytes[0]===0xff && bytes[1]===0xfe) return strict(bytes,'utf-16le');
  if (bytes[0]===0xfe && bytes[1]===0xff) return strict(bytes,'utf-16be');
  const html = htmlType.test(contentType);
  const declared = charset(contentType) || (html ? htmlCharset(bytes) : undefined);
  if (declared) return strict(bytes, declared);
  try { return strict(bytes,'utf-8'); }
  catch (err) {
    // Legacy undeclared HTML may be Latin-1/Windows-1252. Other media fail closed.
    if (html) return strict(bytes,'windows-1252');
    throw err;
  }
}
