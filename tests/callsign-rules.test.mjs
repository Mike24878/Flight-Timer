// Unit tests (plain Node, no browser) for site/callsigns.js: how flight numbers map to live callsigns, one test per
// airline rule. Run alone with: node -e "import('./tests/callsign-rules.test.mjs').then(async m=>{for(const t of m.tests){await t.fn({assert:(await import('node:assert/strict')).default});console.log('PASS',t.name)}})"
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url);
const CSF=require(path.join(ROOT,'site/callsigns.js'));
// the app's own IATA -> ICAO map, read from app.js so the tests use exactly what the app uses
const appSrc=fs.readFileSync(path.join(ROOT,'site/app.js'),'utf8');
const IATA2ICAO=JSON.parse(appSrc.match(/const IATA2ICAO=(\{[^}]*\})/)[1].replace(/'/g,'"'));
CSF.use(IATA2ICAO);
const css=(q,net)=>CSF.cands(q,net).map(c=>c.cs);
const t=(name,fn)=>({name,fn:async({assert})=>fn(assert)});

export const tests=[
  t('table: generated, and tiers follow the research table',a=>{
    a.ok(Object.keys(CSF.RULES).length>=100,'rules table is filled');
    a.equal(CSF.tier('DAL'),'n');a.equal(CSF.tier('SWA'),'n');a.equal(CSF.tier('UAL'),'n');a.equal(CSF.tier('AAL'),'n');// AAL/UAL: "almost all numeric"
    for(const c of ['RYR','EZY','BAW','DLH','EWG','BEL','THY','QTR'])a.equal(CSF.tier(c),'a',c);
    for(const c of ['KLM','SAS','SKW'])a.equal(CSF.tier(c),'m',c);
    a.equal(CSF.tier('NKS'),'?','not in the research table');
  }),
  t('table: site/callsigns.js matches the CSV when the CSV is present',async a=>{
    const csv=path.join(ROOT,'wip/research/callsign_formats.csv');if(!fs.existsSync(csv))return;// research branch not merged here
    const {build,splice}=await import(path.join(ROOT,'scripts/build-callsign-rules.mjs'));
    const js=fs.readFileSync(path.join(ROOT,'site/callsigns.js'),'utf8');a.equal(splice(js,build(fs.readFileSync(csv,'utf8')).block),js,'run node scripts/build-callsign-rules.mjs');
  }),
  t('generator: tiers, padding widths and evidence floor come from CSV cells only',async a=>{
    const {build}=await import(path.join(ROOT,'scripts/build-callsign-rules.mjs'));
    const H='icao,iata,uses_alphanumeric,pattern_examples,numeric_rule,recoverable,notes,source_urls,secondary_cols,evidence_n,as_of\n';
    const csv=H+[
      'AAA,AA,never,AAA002|AAA10,"numeric only, 2-900",partial,"0/40; 5 numeric IDs have a leading zero",x,,40,2026-12-10..2026-12-12',
      'BBB,BB,never,BBB1|BBB10,"numeric only, 1-9000",partial,0/40,x,,40,2026-12-10..2026-12-12',
      'CCC,CC,sometimes,CCC1A|CCC12,"mix: numeric flight IDs (4-900) plus alphanumeric ones",partial,x,x,,40,2026-12-10',
      'DDD,DD,sometimes,DDD1A|DDD12,"almost all numeric (range 300-900); rare letter suffixes",partial,x,x,,40,2026-12-10',
      'EEE,EE,mostly,EEE1AB|EEE0124,"flight ID mostly digits+letters",N,x,x,,40,2026-12-10',
      'FFF,FF,mostly,FFF1AB,"flight ID mostly digits+letters",N,x,x,,5,2026-12-10',
      'GGG,,,GGG1,,,,x,,40,2026-12-10'].join('\n');
    const {rules,block}=build(csv);
    a.deepEqual(rules,{AAA:'n3',BBB:'n-',CCC:'m',DDD:'n',EEE:'a4'});// FFF: too little evidence; GGG: no classification
    a.match(block,/RULES_AS_OF='2026-12-12'/);
  }),
  t('exact numeric callsign (UA 916 -> UAL916, DL 1003, WN 1003)',a=>{
    a.deepEqual(CSF.cands('UA916',true)[0],{cs:'UAL916',why:'',confirm:0});
    a.equal(CSF.exact('DL1003'),'DAL1003');a.equal(CSF.exact('WN 1003'),'SWA1003');a.equal(CSF.exact('UAL916'),'UAL916');
    a.deepEqual(CSF.rank('UA916','UAL916',[]),{rank:0,why:''});
    a.deepEqual(CSF.rank('UAL916','UAL916',[]),{rank:0,why:''});
  }),
  t('zero padding: AF 2 -> AFR002, IB 124 -> IBE0124, KE 6 -> KAL006, ranked below exact',a=>{
    // AFR and IBE are mostly alphanumeric, so every guess needs the route database; KAL is numeric and pads to 3
    a.deepEqual(css('KE6',true),['KAL6','KAL006']);// network: only the width KAL is seen to use
    a.deepEqual(css('KE6',false),['KAL6','KAL006','KAL0006']);// local search: both widths, the known one first
    a.ok(CSF.cands('KE6',true).slice(1).every(c=>c.why==='pad'&&!c.confirm));
    a.deepEqual(CSF.rank('KE6','KAL006',[]),{rank:0.3,why:'pad'});
    a.ok(CSF.rank('KE6','KAL6',[]).rank<CSF.rank('KE6','KAL006',[]).rank,'exact beats padded');
    a.deepEqual(css('AM3',true),['AMX3','AMX003']);
    // numbers are compared as integers, either way round
    a.ok(CSF.same('AF2','AFR002'));a.ok(CSF.same('IB0124','IBE124'));a.ok(CSF.same('KE 006','KE6'));a.ok(!CSF.same('KE6','KE60'));
    // typed with zeros: the typed callsign is exact, the unpadded one an alternative
    a.deepEqual(CSF.rank('KAL006','KAL006',[]),{rank:0,why:''});a.deepEqual(CSF.rank('KAL006','KAL6',[]),{rank:0.3,why:'pad'});
  }),
  t('zero padding: no padded requests for airlines never seen padding (DAL, UAL)',a=>{
    a.deepEqual(css('DL5',true),['DAL5']);a.deepEqual(css('UA9',true),['UAL9']);
    a.deepEqual(css('DL5',false),['DAL5','DAL005','DAL0005']);// still matched locally (no request)
    a.deepEqual(css('NK12',true),['NKS12','NKS012','NKS0012']);// not in the table: both widths
    a.deepEqual(css('KE6A',true),['KAL6A'],'no padding with a letter suffix');
  }),
  t('alphanumeric airlines: no callsign is guessed from the flight number (BA, FR, U2, LH, TK, QR)',a=>{
    for(const q of ['BA238','FR9647','U21234','LH400','TK1','QR672','EW9000','SN100']){
      a.ok(CSF.hides(q),q);a.equal(CSF.exact(q),'',q);
      a.ok(CSF.cands(q,true).every(c=>c.confirm===1&&c.why==='db'),q+' guesses need the route database');
      const g=CSF.cands(q,true)[0].cs;a.equal(CSF.rank(q,g,[]),null,q+': a guessed callsign alone is no match');
    }
    // the route database's flight number for the plane's callsign is the only way in
    a.deepEqual(CSF.rank('BA238','BAW29G',['BA238']),{rank:0.2,why:'db'});
    a.deepEqual(CSF.rank('BA238','BAW238',['BA238']),{rank:0.2,why:'db'});
    a.equal(CSF.rank('BA238','BAW29G',['BA29G']),null);a.equal(CSF.rank('BA238','BAW29G',[]),null);
    a.deepEqual(CSF.rank('IB124','IBE0124',['IB124']),{rank:0.2,why:'db'});
    // a typed callsign is still exact
    a.deepEqual(CSF.rank('BAW29G','BAW29G',[]),{rank:0,why:''});a.ok(!CSF.hides('BAW238'));a.equal(CSF.exact('RYR1AB'),'RYR1AB');
    a.ok(CSF.same('RYR1AB','RYR1AB'));a.ok(!CSF.same('RYR1AB','FR1'));a.deepEqual(css('RYR1AB',true),['RYR1AB']);
    a.equal(CSF.whyText('db','BAW29G'),'Matched as BAW29G via route database');
  }),
  t('mixed airlines (KLM, SAS) are treated like alphanumeric ones',a=>{
    a.ok(CSF.hides('KL605'));a.ok(CSF.hides('SK4'));a.equal(CSF.rank('KL605','KLM605',[]),null);
    a.deepEqual(CSF.rank('KL605','KLM281',['KL605']),{rank:0.2,why:'db'});// published example: KL605 flew as KLM281
    a.deepEqual(css('SK4',true),['SAS4','SAS004']);
  }),
  t('regional: UA 5432 -> SKW5432, UA 916 never SKW916',a=>{
    a.deepEqual(CSF.regs('UA5432'),['SKW5432','RPA5432','ASH5432','GJS5432']);
    a.deepEqual(CSF.regs('UA916'),[]);a.deepEqual(CSF.regs('UAL5432'),[]);
    const L=CSF.cands('UA5432',true);a.equal(L[0].cs,'UAL5432');a.deepEqual(L.slice(1).map(c=>c.why),['reg','reg','reg','reg']);
    a.deepEqual(CSF.rank('UA5432','SKW5432',[]),{rank:0.5,why:'reg'});
    a.equal(CSF.rank('UA916','SKW916',[]),null);a.equal(CSF.rank('UA5432','SKW5433',[]),null);
    a.deepEqual(CSF.regs('DL4800'),['SKW4800','EDV4800','RPA4800']);a.deepEqual(CSF.regs('AA3400').slice(0,2),['ENY3400','PDT3400']);
    a.ok(CSF.rank('UA5432','UAL5432',[]).rank<CSF.rank('UA5432','SKW5432',[]).rank,'mainline exact beats regional');
  }),
  t('tie-breaks: exact 0 < route database 0.2 < padded 0.3 < regional 0.5',a=>{
    const r=(q,cs,i)=>CSF.rank(q,cs,i).rank;
    a.ok(r('KE6','KAL6',[])<r('KE6','KAL0060',['KE6']));a.ok(r('KE6','KAL0060',['KE6'])<r('KE6','KAL006',[]));
    a.ok(r('KE6','KAL006',[])<r('UA5432','SKW5432',[]));
    a.deepEqual(CSF.rank('UA916','UAL916',['UA1916']),{rank:0,why:''},'a disagreeing database never demotes an exact callsign');
  }),
  t('charter / business-jet operators get no invented rule',a=>{
    // EJA (NetJets) and LXJ (Flexjet) are numeric in the research table; nothing maps an IATA code to them here
    a.equal(CSF.tier('EJA'),'n');a.equal(CSF.parse('1I123').icao,'');a.deepEqual(CSF.cands('1I123',true),[]);
    a.deepEqual(CSF.rank('EJA123','EJA123',[]),{rank:0,why:''});
  }),
  t('parse: forms and junk',a=>{
    a.deepEqual(CSF.parse('ua 0916'),{al:'UA',icao:'UAL',num:916,sfx:'',form:'iata',raw:'UA0916'});
    a.equal(CSF.parse('UAL916K').sfx,'K');a.equal(CSF.parse('hello'),null);a.equal(CSF.parse('UA12345'),null);a.deepEqual(CSF.cands('',true),[]);
  }),
];
