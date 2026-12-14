#!/usr/bin/env node
// Builds the per-airline callsign rules in site/callsigns.js from the research table callsign_formats.csv.
//
// Usage: node scripts/build-callsign-rules.mjs [path/to/callsign_formats.csv] [--check]
//   default CSV: wip/research/callsign_formats.csv (where the research branch keeps it)
//   --check: print what would change and exit 1 if site/callsigns.js is out of date (writes nothing)
//
// Only the block between "BEGIN RULES" and "END RULES" in site/callsigns.js is rewritten. Each airline (ICAO code)
// gets one short string: a tier letter, then what is known about zero padding.
//   tier  n  numeric: uses_alphanumeric = never, or sometimes with "almost all numeric" in numeric_rule
//            (the research's wording for rare letter suffixes such as AAL198R). The flight number is used as the callsign.
//         m  mixed: uses_alphanumeric = sometimes with "mix" in numeric_rule (e.g. KLM, SAS, SKW)
//         a  mostly alphanumeric: uses_alphanumeric = mostly (e.g. RYR, EZY, BAW, DLH, THY, QTR)
//            For m and a the app never trusts a callsign built from the flight number: a route-database lookup
//            has to confirm the flight number first.
//   pad   digits: the widths of zero-padded numeric IDs seen in pattern_examples (AFR002 -> 3, IBE0124 -> 4)
//         -    numeric IDs were seen below 100 and none was padded, so padding is not tried over the network
//         (empty) unknown
// Rows with fewer than MIN_N callsigns of evidence, or with no uses_alphanumeric value, are left out (the app then
// keeps its old behaviour for that airline). No rule here is invented: every value comes from a CSV cell.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const MIN_N=10;
const args=process.argv.slice(2),check=args.includes('--check');
const csvPath=path.resolve(args.find(a=>!a.startsWith('--'))||path.join(ROOT,'wip/research/callsign_formats.csv'));
const target=path.join(ROOT,'site/callsigns.js');

export function parseCsv(text){const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c;continue}
    if(c==='"')q=true;else if(c===',' ){row.push(f);f=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';if(row.length>1||row[0]!=='')rows.push(row);row=[]}else f+=c}
  if(f!==''||row.length){row.push(f);rows.push(row)}
  const head=rows.shift();return rows.map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??''])))}

export function ruleOf(r){
  const icao=(r.icao||'').trim().toUpperCase(),use=(r.uses_alphanumeric||'').trim(),rule=r.numeric_rule||'',n=+r.evidence_n||0;
  if(!/^[A-Z]{3}$/.test(icao)||!use||n<MIN_N)return null;
  let tier;
  if(use==='never')tier='n';
  else if(use==='mostly')tier='a';
  else if(use==='sometimes')tier=/^almost all numeric/i.test(rule)?'n':/^mix/i.test(rule)?'m':null;
  if(!tier)return null;
  // padding widths straight from the examples: an all-digit flight ID of 2+ digits that starts with 0
  const widths=new Set();for(const ex of (r.pattern_examples||'').split('|')){const m=/^[A-Z]{3}(\d+)$/.exec(ex.trim());if(m&&m[1].length>=2&&m[1][0]==='0')widths.add(m[1].length)}
  let pad=[...widths].sort().join('');
  if(!pad){const lz=/(\d+) numeric IDs have a leading zero/.exec(r.notes||''),rg=/(?:range|numeric only,)\s*(\d+)-(\d+)/.exec(rule);
    if(!lz&&rg&&+rg[1]<100)pad='-'}
  return [icao,tier+pad]}

export function build(csvText){const rules={};let asOf='';
  for(const r of parseCsv(csvText)){const x=ruleOf(r);if(x)rules[x[0]]=x[1];const a=/^(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?/.exec(r.as_of||'');if(a){const d=a[2]||a[1];if(d>asOf)asOf=d}}
  const keys=Object.keys(rules).sort(),lines=[];let line='';
  for(const k of keys){const s=`${k}:'${rules[k]}',`;if(line.length+s.length>118){lines.push(line);line=''}line+=s}
  if(line)lines.push(line);
  return {rules,block:`var RULES_AS_OF='${asOf}';\nvar RULES={\n${lines.join('\n').replace(/,$/,'')}};\n`}}

export function splice(js,block){const a=js.indexOf('/* BEGIN RULES'),b=js.indexOf('/* END RULES */');if(a<0||b<a)throw new Error('markers missing in site/callsigns.js');
  const head=js.slice(0,js.indexOf('\n',a)+1);return head+block+js.slice(b)}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!fs.existsSync(csvPath)){console.error('CSV not found: '+csvPath);process.exit(2)}
  const {rules,block}=build(fs.readFileSync(csvPath,'utf8')),js=fs.readFileSync(target,'utf8'),out=splice(js,block);
  const count=t=>Object.values(rules).filter(v=>v[0]===t).length;
  console.log(`${Object.keys(rules).length} airlines: ${count('n')} numeric, ${count('m')} mixed, ${count('a')} mostly alphanumeric`);
  if(check){if(out!==js){console.log('site/callsigns.js is out of date; run without --check');process.exit(1)}console.log('up to date');process.exit(0)}
  fs.writeFileSync(target,out);console.log('wrote '+path.relative(ROOT,target));
}
