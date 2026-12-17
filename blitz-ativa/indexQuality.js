import net from 'node:net';
// Fixed labels only. Provider-controlled hostnames, engine names and errors never enter public telemetry.
const KNOWN_ENGINES=new Set(['google','bing','duckduckgo','brave','mwmbl','qwant','startpage','mojeek','yahoo']);
function engineLabel(value){const s=typeof value==='string'?value.trim().toLowerCase():'';return !s?'missing':KNOWN_ENGINES.has(s)?s:'other';}
function labels(item){const raw=Array.isArray(item?.engines)&&item.engines.length?item.engines:[item?.engine];return [...new Set(raw.slice(0,12).map(engineLabel))];}
function under(host,domain){return host===domain||host.endsWith('.'+domain);}
export function referenceIssue(link){
 const u=new URL(link),h=u.hostname.toLowerCase().replace(/\.$/,'').replace(/^\[|\]$/g,'');
 if(net.isIP(h))return 'literal_ip';
 if(!h.includes('.')||['localhost','local','internal','example','test','invalid','onion'].some(s=>under(h,s))||
    ['example.com','example.org','example.net'].some(s=>under(h,s)))return 'reserved_domain';
 // Reject only recognizable intermediate links, never unwrap or fetch them.
 if((under(h,'google.com')||under(h,'google.com.br'))&&/^\/(url|aclk)(?:\/|$)/.test(u.pathname)||
    under(h,'bing.com')&&/^\/ck\/a(?:\/|$)/.test(u.pathname)||
    under(h,'duckduckgo.com')&&/^\/l(?:\/|$)/.test(u.pathname)||
    ['bit.ly','t.co','tinyurl.com','goo.gl'].some(s=>under(h,s))||
    h==='l.facebook.com'||h==='l.instagram.com')return 'redirect_intermediary';
 return null;
}
export function engineAudit(data){
 const failed={};for(const row of (Array.isArray(data?.unresponsive_engines)?data.unresponsive_engines:[]).slice(0,30)){const k=engineLabel(Array.isArray(row)?row[0]:row);failed[k]=(failed[k]||0)+1;}
 const observed={},accepted={},rejected={};
 function count(target,item){for(const k of labels(item))target[k]=(target[k]||0)+1;}
 return {observed,accepted,rejected,failed,record(item,outcome){count(observed,item);count(outcome==='accepted'?accepted:rejected,item);}};
}
