// Ramp board: ICS parsing, next-event choice, countdown text, the view in the real app, and the /api/ics relay.
// The first groups are pure Node (no browser); the view tests use the shared harness (tests/lib.mjs).
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {allowedUrl,handle,hostOk,MAX_BYTES} from '../netlify/functions/ics.mts';
import {methodNotAllowed} from '../cloudflare/cachekey.ts';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const SRC=fs.readFileSync(path.join(HERE,'..','site','board.js'),'utf8');
const B=(()=>{const w={};new Function('window',SRC)(w);return w.BOARD._})();
const MIN=6e4,HOUR=36e5,DAY=864e5;
const cal=(...ev)=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+ev.map(e=>'BEGIN:VEVENT\r\n'+e.join('\r\n')+'\r\nEND:VEVENT\r\n').join('')+'END:VCALENDAR\r\n';
const iso=ms=>new Date(ms).toISOString().replace(/\.\d+Z/,'Z');
const U=(y,mo,d,h=0,mi=0)=>Date.UTC(y,mo-1,d,h,mi);
const inst=(ics,from,to)=>B.expand(B.parseICS(ics),from,to).sort((a,b)=>a.s-b.s);
const ics=(start,len,title,extra=[])=>['UID:'+title,'DTSTART:'+new Date(start).toISOString().replace(/[-:]|\.\d+/g,''),'DTEND:'+new Date(start+len).toISOString().replace(/[-:]|\.\d+/g,''),'SUMMARY:'+title,...extra];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ve=(...l)=>'BEGIN:VEVENT\r\n'+l.join('\r\n')+'\r\nEND:VEVENT\r\n';
const starts=(c,from,to)=>inst(c,from,to).map(x=>iso(x.s).slice(0,16));
// a US-rules VTIMEZONE five or six hours behind, as exports carry them
const vtz=id=>{const h=id==='America/Chicago'?['-0600','-0500']:['-0500','-0400'];return ['BEGIN:VTIMEZONE','TZID:'+id,'BEGIN:DAYLIGHT','TZOFFSETFROM:'+h[0],'TZOFFSETTO:'+h[1],'DTSTART:19700308T020000','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU','END:DAYLIGHT','BEGIN:STANDARD','TZOFFSETFROM:'+h[1],'TZOFFSETTO:'+h[0],'DTSTART:19701101T020000','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU','END:STANDARD','END:VTIMEZONE',''].join('\r\n')};

export const tests=[
// ---------- parsing ----------
{name:'ics: UTC, TZID (with daylight saving), floating and all-day times',fn:async({assert})=>{
  const t=B.parseICS(cal(
    ['UID:1','DTSTART:20260115T140000Z','DTEND:20260115T150000Z','SUMMARY:Utc'],
    ['UID:2','DTSTART;TZID=America/New_York:20260115T090000','DTEND;TZID=America/New_York:20260115T100000','SUMMARY:Winter'],
    ['UID:3','DTSTART;TZID=America/New_York:20260715T090000','DTEND;TZID=America/New_York:20260715T100000','SUMMARY:Summer'],
    ['UID:4','DTSTART;TZID=Eastern Standard Time:20260715T090000','SUMMARY:Windows name'],
    ['UID:5','DTSTART;TZID=Asia/Kolkata:20260115T090000','DURATION:PT90M','SUMMARY:India'],
    ['UID:6','DTSTART;VALUE=DATE:20260301','DTEND;VALUE=DATE:20260303','SUMMARY:Trip'],
    ['UID:7','DTSTART:20260301T090000','DTEND:20260301T100000','SUMMARY:Floating']));
  const by=n=>t.find(x=>x.t===n);
  assert.equal(by('Utc').s,U(2026,1,15,14));assert.equal(by('Utc').e,U(2026,1,15,15));
  assert.equal(by('Winter').s,U(2026,1,15,14),'EST is UTC-5');
  assert.equal(by('Summer').s,U(2026,7,15,13),'EDT is UTC-4');
  assert.equal(by('Windows name').s,U(2026,7,15,13),'Outlook zone names work');
  assert.equal(by('India').s,U(2026,1,15,3,30));assert.equal(by('India').e-by('India').s,90*MIN,'DURATION');
  assert.equal(by('Trip').a,1);assert.equal(new Date(by('Trip').s).getDate(),1);assert.equal(Math.round((by('Trip').e-by('Trip').s)/DAY),2);
  assert.equal(by('Floating').s,new Date(2026,2,1,9,0).getTime(),'floating time is the device clock')}},
{name:'ics: folded lines, escapes, quoted parameters, alarms and cancelled events',fn:async({assert})=>{
  const t=B.parseICS('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260115T140000Z\nSUMMARY:Lab\\, part\n  two\\nline\nLOCATION;ALTREP="cid:x:y":Room \\;4\nBEGIN:VALARM\nSUMMARY:not me\nDTSTART:20200101T000000Z\nEND:VALARM\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20260116T140000Z\nSTATUS:CANCELLED\nSUMMARY:Gone\nEND:VEVENT\nEND:VCALENDAR');
  assert.equal(t.length,1);assert.equal(t[0].t,'Lab, part two line');assert.equal(t[0].l,'Room ;4')}},
{name:'ics: malformed input never throws and keeps the good events',fn:async({assert})=>{
  for(const bad of ['','not a calendar',null,undefined,'BEGIN:VEVENT','BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:garbage\nEND:VEVENT\nEND:VCALENDAR',
    'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:No start\nEND:VEVENT\nEND:VCALENDAR','BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20261301T250000Z\nEND:VEVENT\nEND:VCALENDAR','\u0000\uffff:::;;;==',
    'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=Nowhere/Land:20260115T090000\nSUMMARY:Odd zone\nRRULE:FREQ=SECONDLY\nEND:VEVENT\nEND:VCALENDAR'])
    assert.doesNotThrow(()=>{B.expand(B.parseICS(bad),0,Date.now()+DAY*30)});
  const t=B.parseICS('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:bad\nSUMMARY:x\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;TZID=Nowhere/Land:20260115T090000\nSUMMARY:Odd zone\nRRULE:FREQ=SECONDLY\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20260115T090000Z\nSUMMARY:Fine\nEND:VEVENT\n');
  assert.deepEqual(t.map(x=>x.t),['Odd zone (check time)','Fine'],'an unknown zone falls back to the device clock and says so; an unknown rule is flagged');assert.equal(t[0].r.bad,1)}},
{name:'ics: a huge file is capped',fn:async({assert})=>{
  let s='BEGIN:VCALENDAR\n';for(let i=0;i<6000;i++)s+=`BEGIN:VEVENT\nDTSTART:20260115T0900${String(i%60).padStart(2,'0')}Z\nSUMMARY:e${i}\nEND:VEVENT\n`;
  assert.ok(B.parseICS(s+'END:VCALENDAR').length<=4000)}},
// ---------- recurrence ----------
{name:'recurrence: daily with COUNT, weekly BYDAY with UNTIL, INTERVAL, EXDATE',fn:async({assert})=>{
  const a=inst(cal(['UID:d','DTSTART:20260105T090000Z','DTEND:20260105T093000Z','RRULE:FREQ=DAILY;COUNT=4','SUMMARY:Daily']),U(2026,1,1),U(2026,2,1));
  assert.deepEqual(a.map(x=>iso(x.s)),['2026-01-05T09:00:00Z','2026-01-06T09:00:00Z','2026-01-07T09:00:00Z','2026-01-08T09:00:00Z']);
  const w=inst(cal(['UID:w','DTSTART:20260105T090000Z','DTEND:20260105T100000Z','RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260114T235959Z','SUMMARY:W']),U(2026,1,1),U(2026,3,1));
  assert.deepEqual(w.map(x=>iso(x.s).slice(0,10)),['2026-01-05','2026-01-07','2026-01-12','2026-01-14']);
  const i2=inst(cal(['UID:i','DTSTART:20260105T090000Z','RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3','SUMMARY:Biweekly']),U(2026,1,1),U(2026,3,1));
  assert.deepEqual(i2.map(x=>iso(x.s).slice(0,10)),['2026-01-05','2026-01-19','2026-02-02'],'start weekday is used when BYDAY is missing');
  const ex=inst(cal(['UID:x','DTSTART:20260105T090000Z','RRULE:FREQ=DAILY;COUNT=3','EXDATE:20260106T090000Z','SUMMARY:X']),U(2026,1,1),U(2026,2,1));
  assert.deepEqual(ex.map(x=>iso(x.s).slice(0,10)),['2026-01-05','2026-01-07']);
  const du=inst(cal(['UID:u','DTSTART;VALUE=DATE:20260105','RRULE:FREQ=DAILY;UNTIL=20260107','SUMMARY:Day']),U(2026,1,1),U(2026,2,1));
  assert.equal(du.length,3,'a date UNTIL includes that day');assert.ok(du.every(x=>x.a))}},
{name:'recurrence: weekly lectures keep their local time across daylight saving; a moved instance replaces the original',fn:async({assert})=>{
  const r=inst(cal(
    ['UID:l','DTSTART;TZID=America/New_York:20260302T090000','DTEND;TZID=America/New_York:20260302T100000','RRULE:FREQ=WEEKLY;COUNT=3','SUMMARY:Lecture'],
    ['UID:l','RECURRENCE-ID;TZID=America/New_York:20260309T090000','DTSTART;TZID=America/New_York:20260309T150000','DTEND;TZID=America/New_York:20260309T160000','SUMMARY:Lecture (moved)']),U(2026,3,1),U(2026,4,1));
  assert.deepEqual(r.map(x=>x.t+' '+iso(x.s)),['Lecture 2026-03-02T14:00:00Z','Lecture (moved) 2026-03-09T19:00:00Z','Lecture 2026-03-16T13:00:00Z'],'EST then EDT (the 9th is after the clocks changed)')}},
{name:'recurrence: monthly on the 31st skips short months, windows are respected, runaway rules are capped',fn:async({assert})=>{
  const m=inst(cal(['UID:m','DTSTART:20260131T100000Z','RRULE:FREQ=MONTHLY;COUNT=4','SUMMARY:M']),U(2026,1,1),U(2026,12,31));
  assert.deepEqual(m.map(x=>iso(x.s).slice(0,10)),['2026-01-31','2026-03-31','2026-05-31','2026-07-31'],'short months are skipped and do not use up the COUNT');
  const far=inst(cal(['UID:f','DTSTART:20100101T080000Z','RRULE:FREQ=DAILY','SUMMARY:Old']),U(2026,1,1),U(2026,1,4));
  assert.equal(far.length,3,'only the window is returned');
  const big=inst(cal(['UID:b','DTSTART:20260101T080000Z','RRULE:FREQ=DAILY','SUMMARY:All']),U(2026,1,1),U(2036,1,1));assert.ok(big.length<=400)}},
// ---------- exports from the calendar apps students use ----------
// These are NOT real feeds: they are written by hand from knowledge of each product's export style.
{name:'exports (hand-written in Google style): weekly class across the clock change, a removed week and a moved week',fn:async({assert})=>{
  const c='BEGIN:VCALENDAR\r\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\r\nVERSION:2.0\r\nX-WR-TIMEZONE:America/New_York\r\n'+vtz('America/New_York')+
    ve('DTSTART;TZID=America/New_York:20261019T093000','DTEND;TZID=America/New_York:20261019T104500','RRULE:FREQ=WEEKLY;WKST=SU;UNTIL=20261124T045959Z;BYDAY=MO,WE','EXDATE;TZID=America/New_York:20261104T093000','UID:abc@google.com','SUMMARY:BIO 101')+
    ve('DTSTART;TZID=America/New_York:20261109T130000','DTEND;TZID=America/New_York:20261109T141500','UID:abc@google.com','RECURRENCE-ID;TZID=America/New_York:20261109T093000','SUMMARY:BIO 101')+'END:VCALENDAR\r\n';
  assert.deepEqual(starts(c,U(2026,10,26),U(2026,11,12)),['2026-10-26T13:30','2026-10-28T13:30','2026-11-02T14:30','2026-11-09T18:00','2026-11-11T14:30'])}},
{name:'exports (hand-written in Apple iCloud style): alarms, VTIMEZONE, a fortnightly lab with COUNT',fn:async({assert})=>{
  const c='BEGIN:VCALENDAR\r\nCALSCALE:GREGORIAN\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//macOS 15.0//EN\r\n'+vtz('America/Chicago')+
    ve('TRANSP:OPAQUE','DTSTART;TZID=America/Chicago:20261020T140000','UID:6F1C0C0A-1111-4222-9333-ABCDEF012345','DURATION:PT1H50M','RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3','SUMMARY:Chem lab','LOCATION:Noyes 101\\n505 S Mathews','BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY','DESCRIPTION:Reminder','END:VALARM')+'END:VCALENDAR\r\n';
  const r=inst(c,U(2026,10,1),U(2026,12,1));assert.deepEqual(r.map(x=>iso(x.s).slice(0,16)),['2026-10-20T19:00','2026-11-03T20:00','2026-11-17T20:00']);assert.ok(r.every(x=>x.e-x.s===110*MIN))}},
{name:'exports (hand-written in Outlook / Microsoft 365 style): Windows zone names, custom VTIMEZONE, second Tuesday, quoted TZID',fn:async({assert})=>{
  const c='BEGIN:VCALENDAR\r\nMETHOD:PUBLISH\r\nPRODID:Microsoft Exchange Server 2010\r\nVERSION:2.0\r\n'+vtz('Customized Time Zone')+
    ve('UID:040000008200E00074C5B7101A82E008A','SUMMARY:Advising','DTSTART;TZID=Eastern Standard Time:20261013T110000','DTEND;TZID=Eastern Standard Time:20261013T113000','RRULE:FREQ=MONTHLY;COUNT=3;BYDAY=2TU')+
    ve('UID:2','SUMMARY:Custom','DTSTART;TZID="Customized Time Zone":20261030T090000','DTEND;TZID="Customized Time Zone":20261030T100000','RRULE:FREQ=WEEKLY;COUNT=2;BYDAY=FR')+
    ve('UID:3','SUMMARY:India','DTSTART;TZID="India Standard Time":20261102T090000')+
    ve('UID:4','SUMMARY:Arizona','DTSTART;TZID=US Mountain Standard Time:20261102T090000')+
    ve('UID:5','SUMMARY:Perth','DTSTART;TZID=W. Australia Standard Time:20261102T090000')+
    ve('UID:6','SUMMARY:Mozilla','DTSTART;TZID=/mozilla.org/20050126_1/America/Argentina/Buenos_Aires:20261102T090000')+'END:VCALENDAR\r\n';
  const r=inst(c,U(2026,10,1),U(2027,1,1)),of=n=>r.filter(x=>x.t===n).map(x=>iso(x.s).slice(0,16));
  assert.deepEqual(of('Advising'),['2026-10-13T15:00','2026-11-10T16:00','2026-12-08T16:00']);
  assert.deepEqual(of('Custom'),['2026-10-30T13:00','2026-11-06T14:00'],'the calendar\'s own zone rules are used, both sides of the change');
  assert.deepEqual([of('India'),of('Arizona'),of('Perth'),of('Mozilla')].flat(),['2026-11-02T03:30','2026-11-02T16:00','2026-11-02T01:00','2026-11-02T12:00'])}},
{name:'exports (hand-written in Canvas, Blackboard and Moodle style): deadlines with no length, all-day items, quoted TZID',fn:async({assert})=>{
  const c='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:icalendar-ruby\r\n'+
    ve('DTSTAMP:20261001T000000Z','UID:event-assignment-123','DTSTART;VALUE=DATE-TIME:20261103T045900Z','DTEND;VALUE=DATE-TIME:20261103T045900Z','CLASS:PUBLIC','SUMMARY:Problem set 4 [MATH 241]')+
    ve('UID:event-calendar-event-9','DTSTART;VALUE=DATE;VALUE=DATE:20261105','SUMMARY:Reading day')+
    ve('UID:_blackboard.platform.gradebook2.GradableItem-_9_1','DTSTART;TZID="America/New_York":20261104T235900','DTEND;TZID="America/New_York":20261104T235900','SUMMARY:Essay 2')+
    ve('UID:5512@moodle.example.edu','SUMMARY:Quiz 3 closes','DTSTART:20261106T170000Z','DTEND:20261106T170000Z','CATEGORIES:PHYS 201')+'END:VCALENDAR\r\n';
  const r=inst(c,U(2026,11,1),U(2026,11,30));
  assert.deepEqual(r.filter(x=>!x.a).map(x=>iso(x.s).slice(0,16)+' '+x.t),['2026-11-03T04:59 Problem set 4 [MATH 241]','2026-11-05T04:59 Essay 2','2026-11-06T17:00 Quiz 3 closes']);
  assert.equal(r.filter(x=>x.a).length,1)}},
// ---------- repeat rules (checked against python icalendar + recurring-ical-events) ----------
{name:'recurrence: monthly and yearly rules give every date, not only the first',fn:async({assert})=>{
  const d=(rule,start='20260105T090000Z')=>inst(cal(['UID:r','DTSTART:'+start,'RRULE:'+rule,'SUMMARY:R']),U(2026,1,1),U(2028,1,1)).map(x=>iso(x.s).slice(0,10));
  assert.deepEqual(d('FREQ=MONTHLY;BYDAY=-1FR;COUNT=4','20260130T090000Z'),['2026-01-30','2026-02-27','2026-03-27','2026-04-24']);
  assert.deepEqual(d('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3','20260130T090000Z'),['2026-01-30','2026-02-27','2026-03-31']);
  assert.deepEqual(d('FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3','20260131T090000Z'),['2026-01-31','2026-02-28','2026-03-31']);
  assert.deepEqual(d('FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=4','20260115T090000Z'),['2026-01-15','2026-02-01','2026-02-15','2026-03-01']);
  assert.deepEqual(d('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH;COUNT=2','20261126T090000Z'),['2026-11-26','2027-11-25']);
  assert.deepEqual(d('FREQ=DAILY;BYDAY=MO,WE;COUNT=4'),['2026-01-05','2026-01-07','2026-01-12','2026-01-14']);
  assert.deepEqual(d('FREQ=WEEKLY;BYMONTH=3;COUNT=3','20260302T090000Z'),['2026-03-02','2026-03-09','2026-03-16']);
  assert.deepEqual(d('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU;COUNT=4','20260106T090000Z'),['2026-01-06','2026-01-18','2026-01-20','2026-02-01']);
  assert.deepEqual(d('FREQ=WEEKLY;BYDAY=TU;COUNT=3'),['2026-01-05','2026-01-06','2026-01-13'],'DTSTART is always the first one and counts')}},
{name:'recurrence: a cancelled week disappears, extra dates appear, "this and following" moves the rest',fn:async({assert})=>{
  const base=['UID:c','DTSTART;TZID=America/New_York:20261019T090000','DTEND;TZID=America/New_York:20261019T100000','RRULE:FREQ=WEEKLY;COUNT=4','SUMMARY:C'];
  const at=(...x)=>starts(cal(...x),U(2026,10,1),U(2026,12,1));
  assert.deepEqual(at(base,['UID:c','RECURRENCE-ID;TZID=America/New_York:20261026T090000','DTSTART;TZID=America/New_York:20261026T090000','STATUS:CANCELLED','SUMMARY:C']),['2026-10-19T13:00','2026-11-02T14:00','2026-11-09T14:00']);
  assert.deepEqual(at([...base,'RDATE;TZID=America/New_York:20261022T090000','EXDATE;VALUE=DATE:20261102']),['2026-10-19T13:00','2026-10-22T13:00','2026-10-26T13:00','2026-11-09T14:00']);
  assert.deepEqual(at(base,['UID:c','RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20261026T090000','DTSTART;TZID=America/New_York:20261027T150000','DTEND;TZID=America/New_York:20261027T160000','SUMMARY:C']),['2026-10-19T13:00','2026-10-27T19:00','2026-11-03T20:00','2026-11-10T20:00'])}},
{name:'times that the clocks skip or repeat, far-east zones, and day durations follow the calendar standard',fn:async({assert})=>{
  const one=(z,v,extra=[])=>B.parseICS(cal(['DTSTART;TZID='+z+':'+v,...extra,'SUMMARY:x']))[0];
  assert.equal(one('America/New_York','20260308T023000').s,U(2026,3,8,7,30),'skipped: offset from before the gap');
  assert.equal(one('America/New_York','20261101T013000').s,U(2026,11,1,5,30),'repeated: the first time');
  assert.equal(one('Pacific/Auckland','20260927T013000').s,U(2026,9,26,13,30));assert.equal(one('Pacific/Auckland','20260405T023000').s,U(2026,4,4,13,30));
  const d=one('America/New_York','20261031T090000',['DURATION:P1D']);assert.equal(d.e-d.s,25*HOUR,'one day later, same clock time')}},
{name:'a repeat or zone that cannot be worked out is said out loud, never guessed silently',fn:async({assert})=>{
  const t=B.parseICS(cal(['UID:a','DTSTART:20260105T090000Z','RRULE:FREQ=YEARLY;BYWEEKNO=3;BYDAY=MO','SUMMARY:Odd'],['UID:b','DTSTART;TZID=Mars/Olympus:20260105T090000','SUMMARY:Far']));
  assert.deepEqual(t.map(x=>x.t+' '+x.q),['Odd (check time) 1','Far (check time) 1']);
  assert.equal(B.expand(t.slice(0,1),U(2026,1,1),U(2027,1,1)).length,1);
  const z='BEGIN:VTIMEZONE\r\nTZID:Listed\r\nBEGIN:STANDARD\r\nTZOFFSETTO:-0500\r\nDTSTART:20251102T020000\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nTZOFFSETTO:-0400\r\nDTSTART:20260308T020000\r\nRDATE:20270314T020000\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n';
  assert.equal(B.parseICS(z+cal(['DTSTART;TZID=Listed:20260601T090000','SUMMARY:L']))[0].q,1,'summer time listed by date is flagged, not ignored')}},
{name:'repeats saved by the previous version still work',fn:async({assert})=>{
  const raw={u:'o',t:'Old',l:'',s:U(2026,1,5,9),e:U(2026,1,5,10),a:0,tz:'UTC',w:[2026,1,5,9,0,0],r:{f:'WEEKLY',i:1,c:3,d:[1,3]}};
  assert.deepEqual(B.expand([raw],U(2026,1,1),U(2026,2,1)).map(x=>iso(x.s).slice(0,10)),['2026-01-05','2026-01-07','2026-01-12'])}},
// ---------- size and hostile input ----------
{name:'a long history does not push coming events off the end',fn:async({assert})=>{
  const ev=[];for(let i=0;i<4500;i++)ev.push(['UID:p'+i,'DTSTART:'+new Date(U(2020,1,1)+i*HOUR*8).toISOString().replace(/[-:]|\.\d+/g,''),'SUMMARY:past']);
  ev.push(['UID:n','DTSTART:20261201T090000Z','SUMMARY:Next class']);
  const t=B.parseICS(cal(...ev),U(2026,11,30));assert.equal(t.length,4000);assert.ok(t.some(x=>x.t==='Next class'))}},
{name:'old or hostile repeat rules expand quickly and correctly',fn:async({assert})=>{
  const run=c=>{const a=performance.now(),r=B.expand(B.parseICS(c,U(2026,12,1)),U(2026,12,1),U(2027,1,30));return [r,performance.now()-a]};
  let [r,ms]=run(cal(['UID:h','DTSTART:19000101T090000Z','RRULE:FREQ=WEEKLY;BYDAY='+Array(1000).fill('MO').join(','),'SUMMARY:h']));
  assert.ok(ms<200,'repeated BYDAY took '+ms);assert.equal(r.length,8);assert.equal(iso(r[0].s),'2026-12-07T09:00:00Z');
  [r,ms]=run(cal(...Array.from({length:100},(_,i)=>['UID:'+i,'DTSTART:19000101T090000Z','RRULE:FREQ=DAILY','SUMMARY:d'])));
  assert.ok(ms<200,'100 daily from 1900 took '+ms);assert.equal(r.length,6000);
  [r,ms]=run(cal(['UID:i','DTSTART:19000101T090000Z','RRULE:FREQ=WEEKLY;INTERVAL=3','SUMMARY:i']));
  assert.ok(r.every(x=>(x.s-U(1900,1,1,9))%(21*DAY)===0)&&r.length===3,'the jump ahead keeps the interval in step');
  [r,ms]=run(cal(...Array.from({length:4000},(_,i)=>['UID:'+i,'DTSTART:19000101T090000Z','RRULE:FREQ=DAILY;COUNT=5000','SUMMARY:c'])));
  assert.ok(ms<1500,'total work is capped, took '+ms)}},
// ---------- choosing the event ----------
{name:'next event: the running one counts up, then the next one; all-day events stay off the main line',fn:async({assert})=>{
  const now=U(2026,5,1,12,0),ev=B.expand(B.parseICS(cal(
    ['UID:a','DTSTART:20260501T113000Z','DTEND:20260501T123000Z','SUMMARY:Seminar'],
    ['UID:b','DTSTART:20260501T130000Z','DTEND:20260501T140000Z','SUMMARY:Lab','LOCATION:Room 4'],
    ['UID:c','DTSTART:20260501T150000Z','DTEND:20260501T160000Z','SUMMARY:Gym'],
    ['UID:d','DTSTART;VALUE=DATE:20260501','SUMMARY:Birthday'],
    ['UID:e','DTSTART:20260430T100000Z','DTEND:20260430T110000Z','SUMMARY:Yesterday'])),now-DAY,now+30*DAY);
  let p=B.pick(ev,now);assert.equal(p.cur.t,'Seminar');assert.equal(p.next.t,'Lab');assert.equal(B.fmtCount(p.cur.s-now).text,'+0:30');assert.ok(p.today.length===0||p.today[0]==='Birthday');
  p=B.pick(ev,now+31*MIN);assert.equal(p.cur.t,'Lab','moves on when the seminar ends');assert.equal(p.next.t,'Gym');assert.equal(B.fmtCount(p.cur.s-(now+31*MIN)).text,'-0:29');
  p=B.pick(ev,U(2026,5,1,13,30));assert.equal(p.cur.t,'Lab');assert.equal(B.fmtCount(p.cur.s-U(2026,5,1,13,30)).text,'+0:30');
  p=B.pick(ev,U(2026,5,1,16,30));assert.equal(p.cur,null,'nothing left today');
  assert.equal(B.pick([],now).cur,null)}},
{name:'next event: a short event inside a long one takes over while it runs; zero-length items still show for a few minutes',fn:async({assert})=>{
  const ev=[{id:1,t:'Work',l:'',s:U(2026,5,1,9),e:U(2026,5,1,17),a:false},{id:2,t:'Call',l:'',s:U(2026,5,1,10),e:U(2026,5,1,10,30),a:false},{id:3,t:'Due: essay',l:'',s:U(2026,5,1,18),e:U(2026,5,1,18),a:false}];
  assert.equal(B.pick(ev,U(2026,5,1,10,10)).cur.t,'Call');assert.equal(B.pick(ev,U(2026,5,1,10,40)).cur.t,'Work');
  assert.equal(B.pick(ev,U(2026,5,1,18,2)).cur.t,'Due: essay');assert.equal(B.pick(ev,U(2026,5,1,18,6)).cur,null)}},
{name:'countdown text: -0:12, +0:05, hours above 9, days',fn:async({assert})=>{
  const f=ms=>B.fmtCount(ms).text;
  assert.equal(f(12*MIN),'-0:12');assert.equal(f(11.2*MIN),'-0:12','rounds up so it never shows 0 early');assert.equal(f(1),'-0:01');assert.equal(f(0),'+0:00');
  assert.equal(f(-5*MIN),'+0:05');assert.equal(f(-5*MIN-59e3),'+0:05');assert.equal(f(-6*MIN),'+0:06');
  assert.equal(f(9*HOUR+5*MIN),'-9:05');assert.equal(f(12*HOUR+5*MIN),'-12:05');assert.equal(f(-(10*HOUR+30*MIN)),'+10:30');
  assert.equal(f(4*DAY+6*HOUR),'-4D06H');assert.equal(B.fmtCount(12*MIN).up,false);assert.equal(B.fmtCount(-MIN).up,true);
  assert.equal(B.hm(23*MIN),'0:23');assert.equal(B.hm(95*MIN),'1:35')}},
{name:'tags: three letters from the title, your own tag wins',fn:async({assert})=>{
  assert.equal(B.tagOf('Chemistry lecture'),'CHE');assert.equal(B.tagOf('Meet with the dean of arts'),'MDA');assert.equal(B.tagOf('go'),'GO-');assert.equal(B.tagOf(''),'---');assert.equal(B.tagOf('!!!'),'---');
  assert.equal(B.tagOf('Chemistry lecture',{'chemistry lecture':'CHM'}),'CHM');assert.equal(B.tagOf('Chemistry lecture',{'chemistry lecture':'<b>'}),'CHE','bad tags are ignored')}},
{name:'addresses: webcal becomes https, other hosts are refused, the masked form hides the secret',fn:async({assert})=>{
  assert.equal(B.normUrl('webcal://p12-caldav.icloud.com/published/2/abc'),'https://p12-caldav.icloud.com/published/2/abc');
  assert.ok(B.normUrl(' https://calendar.google.com/calendar/ical/x%40gmail.com/private-123/basic.ics '));
  for(const u of ['http://calendar.google.com/a.ics','https://evil.example/a.ics','https://calendar.google.com.evil.example/a.ics','https://u:p@calendar.google.com/a','javascript:alert(1)','','file:///etc/passwd','https://calendar.google.com:8443/a'])assert.equal(B.normUrl(u),'',u);
  const m=B.maskUrl('https://calendar.google.com/calendar/ical/me%40x.com/private-SECRET123/basic.ics');assert.ok(m.startsWith('calendar.google.com/')&&!/SECRET|private|me%40/.test(m))}},
// ---------- the relay (netlify/functions/ics.mts, which cloudflare/worker.ts mounts at /api/ics) ----------
{name:'/api/ics: only https calendar hosts are allowed',fn:async({assert})=>{
  for(const h of ['calendar.google.com','outlook.office365.com','outlook.live.com','p01-caldav.icloud.com','p123-caldav.icloud.com','CALENDAR.GOOGLE.COM'])assert.ok(hostOk(h),h);
  for(const h of ['caldav.icloud.com','evil.com','calendar.google.com.evil.com','xcalendar.google.com','p1-caldav.icloud.com.evil.com','localhost','127.0.0.1','169.254.169.254','p1234-caldav.icloud.com'])assert.ok(!hostOk(h),h);
  const ok='https://calendar.google.com/calendar/ical/a/private-1/basic.ics';assert.ok(allowedUrl(ok));
  for(const u of ['http://calendar.google.com/x','https://calendar.google.com:444/x','https://a:b@calendar.google.com/x','ftp://calendar.google.com/x','//calendar.google.com/x','','x','https://169.254.169.254/'+'a'.repeat(10),'https://calendar.google.com/'+'a'.repeat(3000),null,undefined])assert.equal(allowedUrl(u),null,String(u).slice(0,40));}},
{name:'/api/ics: refused addresses never reach fetch; answers are private and uncached',fn:async({assert})=>{
  let calls=0;const f=async()=>{calls++;return new Response('x')};
  const r=await handle(new Request('https://t.test/api/ics?u='+encodeURIComponent('https://evil.example/a.ics')),f);
  assert.equal(r.status,400);assert.equal(calls,0);assert.equal(r.headers.get('cache-control'),'private, no-store');
  assert.equal((await handle(new Request('https://t.test/api/ics'),f)).status,400);
  for(const method of ['PUT','DELETE','PATCH'])assert.equal((await handle(new Request('https://t.test/api/ics?u=x',{method}),f)).status,405);assert.equal(calls,0);
  assert.equal(methodNotAllowed('POST','/api/ics'),null,'the handler checks methods itself');assert.equal(methodNotAllowed('GET','/api/ics'),null)}},
{name:'/api/ics: returns the calendar as text/calendar with private headers, without logging the address',fn:async({assert})=>{
  const secret='https://calendar.google.com/calendar/ical/me%40x.com/private-SECRETTOKEN/basic.ics',seen=[];
  const logs=[];const orig={l:console.log,e:console.error,w:console.warn,i:console.info};for(const k of ['log','error','warn','info'])console[k]=(...a)=>logs.push(a.join(' '));
  let r,r2;try{
    r=await handle(new Request('https://t.test/api/ics?u='+encodeURIComponent(secret)),async(u,o)=>{seen.push([u,o]);return new Response(cal(['DTSTART:20260101T090000Z','SUMMARY:Hi']),{headers:{'content-type':'text/plain'}})});
    r2=await handle(new Request('https://t.test/api/ics?u='+encodeURIComponent(secret)),async()=>{throw new Error('boom '+secret)});
  }finally{console.log=orig.l;console.error=orig.e;console.warn=orig.w;console.info=orig.i}
  assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^text\/calendar/);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.match(await r.text(),/BEGIN:VCALENDAR/);assert.equal(seen[0][0],secret);assert.equal(seen[0][1].redirect,'manual');assert.ok(seen[0][1].signal);assert.ok(!('cookie' in seen[0][1].headers));
  assert.equal(r2.status,502);assert.ok(!(await r2.text()).includes('SECRETTOKEN'));assert.deepEqual(logs.filter(l=>/SECRET/.test(l)),[])}},
{name:'/api/ics: a feed over 2 MB is refused, by header or by streaming; non-calendars are refused',fn:async({assert})=>{
  const q='https://t.test/api/ics?u='+encodeURIComponent('https://calendar.google.com/calendar/ical/a/b/basic.ics');
  assert.equal(MAX_BYTES,2*1024*1024);
  assert.equal((await handle(new Request(q),async()=>new Response('BEGIN:VCALENDAR',{headers:{'content-length':String(MAX_BYTES+1)}}))).status,413);
  let pulled=0;const stream=new ReadableStream({pull(c){pulled++;c.enqueue(new TextEncoder().encode('BEGIN:VCALENDAR\n'+'x'.repeat(1<<20)));if(pulled>50)c.close()}});
  const r=await handle(new Request(q),async()=>new Response(stream));assert.equal(r.status,413);assert.ok(pulled<=4,'stops reading soon after the cap ('+pulled+')');
  const okBig=await handle(new Request(q),async()=>new Response('BEGIN:VCALENDAR\n'+'x'.repeat(MAX_BYTES-100)));assert.equal(okBig.status,200);
  assert.equal((await handle(new Request(q),async()=>new Response('<html>login</html>'))).status,422);
  assert.equal((await handle(new Request(q),async()=>new Response('no',{status:404}))).status,404);
  assert.equal((await handle(new Request(q),async()=>new Response('no',{status:500}))).status,502)}},
{name:'/api/ics: redirects are followed only to allowed hosts',fn:async({assert})=>{
  const q='https://t.test/api/ics?u='+encodeURIComponent('https://calendar.google.com/calendar/ical/a/b/basic.ics');
  const to=async(loc)=>handle(new Request(q),async u=>u.includes('calendar.google.com')?new Response('',{status:302,headers:{location:loc}}):new Response('BEGIN:VCALENDAR\nEND:VCALENDAR'));
  assert.equal((await to('https://evil.example/x')).status,502);assert.equal((await to('http://p1-caldav.icloud.com/x')).status,502);assert.equal((await to('https://p1-caldav.icloud.com/x')).status,200);
  assert.equal((await handle(new Request(q),async()=>new Response('',{status:302,headers:{location:'/again'}}))).status,502,'a loop ends')}},
{name:'/api/ics: POST takes the address in the body and needs the app header; GET still works',fn:async({assert})=>{
  const secret='https://calendar.google.com/calendar/ical/a/private-9/basic.ics';let seen=[];const f=async u=>{seen.push(u);return new Response('BEGIN:VCALENDAR\nEND:VCALENDAR')};
  const post=(body,h={'x-flight-timer':'1'})=>handle(new Request('https://t.test/api/ics',{method:'POST',headers:{'content-type':'application/json',...h},body}),f);
  const r=await post(JSON.stringify({u:secret}));assert.equal(r.status,200);assert.deepEqual(seen,[secret]);
  assert.equal(r.headers.get('content-disposition'),'attachment');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  seen=[];assert.equal((await post(JSON.stringify({u:secret}),{})).status,403);assert.equal((await post(JSON.stringify({u:secret}),{'x-flight-timer':'2'})).status,403);
  for(const body of ['','nonsense','null','{"u":5}',JSON.stringify({u:'https://evil.example/a.ics'}),JSON.stringify({u:secret,pad:'x'.repeat(9000)})])assert.equal((await post(body)).status,400,body.slice(0,30));
  assert.deepEqual(seen,[]);
  const o=await handle(new Request('https://t.test/api/ics',{method:'OPTIONS'}),f);assert.equal(o.status,204);assert.equal(o.headers.get('access-control-allow-origin'),null);
  assert.equal((await handle(new Request('https://t.test/api/ics?u='+encodeURIComponent(secret)),f)).status,200)}},
{name:'worker mounts /api/ics and keeps its secrets out of logs',fn:async({assert})=>{
  const w=fs.readFileSync(path.join(HERE,'..','cloudflare','worker.ts'),'utf8');assert.match(w,/case "\/api\/ics":\s*\/\/[^\n]*\n\s*return ics\(req\)/);assert.match(w,/import ics from/);
  assert.ok(!/cached\(req, ctx, \(\) => ics/.test(w),'never edge-cached');assert.ok(/console\.error\("worker", url\.pathname, e\)/.test(w),'logs the path only, not the query');
  const n=fs.readFileSync(path.join(HERE,'..','netlify','functions','ics.mts'),'utf8');assert.match(n,/path: "\/api\/ics"/)}},
// ---------- the view ----------
{name:'view: opens from the button and the B key, shows the next event as a countdown, closes with Esc',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),a=await openApp({storage:{'ft2.board':{v:1,plan:true,url:'',urlRaw:[],files:[{id:'f1',name:'cal.ics',at:now,raw:B.parseICS(cal(ics(now+11.5*MIN,HOUR,'Chemistry lecture',['LOCATION:Room 204']),ics(now+3*HOUR,HOUR,'Gym')))}],tags:{}}}});const {page}=a;
  try{
    assert.equal(await page.locator('#boardBtn').count(),1);
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
    const sign=await page.locator('.rb-sign').innerText();
    assert.match(sign,/CHEMISTRY LECTURE/i);assert.match(await page.locator('.rb-big').innerText(),/CHE\s*-0:12/);
    assert.match(sign,/GATE\s*ROOM 204/i);assert.match(sign,/THEN\s*GYM/i);
    const live=await page.locator('#rbLive').textContent();assert.match(live,/Next: Chemistry lecture at .*in 12 minutes\. Location: Room 204\. Then: Gym/);
    assert.equal(await page.locator('.rb-sign > [aria-hidden=true]').count(),1,'the dots are hidden from screen readers; the live sentence is not');
    assert.equal(await page.locator('#rbLive').getAttribute('aria-live'),'polite');
    await page.keyboard.press('Escape');await page.waitForSelector('dialog.rb:not([open])',{state:'attached'});
    await page.keyboard.press('b');await page.waitForSelector('dialog.rb[open]');
    assert.ok(await page.locator('#rbClose').isVisible());
    await page.locator('#rbClose').click();await page.waitForSelector('dialog.rb:not([open])',{state:'attached'});
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: after the start it counts up in green and moves to the next event when the first ends; empty state is calm',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),a=await openApp({storage:{'ft2.board':{v:1,plan:true,url:'',urlRaw:[],files:[{id:'f1',name:'c.ics',at:now,raw:B.parseICS(cal(ics(now-5*MIN-20e3,HOUR,'Standup'),ics(now+2*HOUR,HOUR,'Review')))}],tags:{}}}});const {page}=a;
  try{
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
    assert.match(await page.locator('.rb-big').innerText(),/STA\s*\+0:05/);assert.equal(await page.locator('.rb-cd.up').count(),1);
    const colors=await page.evaluate(()=>[getComputedStyle(document.querySelector('.rb-cd')).color,getComputedStyle(document.querySelector('.rb-tag')).color]);
    assert.notEqual(colors[0],colors[1]);
    await page.evaluate(()=>{BOARD.close();localStorage.setItem('ft2.board',JSON.stringify({v:1,plan:true,url:'',urlRaw:[],files:[],tags:{}}))});
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
    assert.match(await page.locator('.rb-sign').innerText(),/RAMP CLEAR[\s\S]*NOTHING SCHEDULED/i);assert.match(await page.locator('#rbLive').textContent(),/Nothing scheduled/);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: Planner tasks, the flight line (destination and minutes to landing) and the weather line',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),a=await openApp({storage:{'ft2.plan':{v:1,tasks:[{id:'t1',title:'Essay draft',course:'c1',due:now+40*MIN,kind:'assignment',done:false,at:now},{id:'t2',title:'Old',course:'',due:now-HOUR,kind:'other',done:true,at:now}],courses:[{id:'c1',name:'History 101',color:'blue'}]}}});const {page}=a;
  try{
    await page.evaluate(()=>new Promise((ok,no)=>{const s=document.createElement('script');s.src='board.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)}));
    await page.evaluate(()=>BOARD.open(()=>({fl:{to:'BOS',eta:Date.now()+22.5*60000},wx:{code:'BOS',t:31,w:'Clear',F:true}})));
    await page.waitForSelector('dialog.rb[open]');
    const t=await page.locator('.rb-sign').innerText();
    assert.match(t,/DUE: ESSAY DRAFT/i);assert.match(t,/GATE\s*HISTORY 101/i);assert.match(t,/FLT\s*BOS\s+LANDS 0:23/i);assert.match(t,/TEMP\s*88°F CLEAR BOS/i);
    assert.match(await page.locator('#rbLive').textContent(),/Your flight to BOS lands in 23 minutes/);
    await page.evaluate(()=>BOARD.close());
    // with Planner turned off in the board the task disappears
    await page.evaluate(()=>{const b=JSON.parse(localStorage.getItem('ft2.board')||'{}');localStorage.setItem('ft2.board',JSON.stringify({...b,v:1,plan:false,files:[],url:'',urlRaw:[],tags:{}}))});
    await page.evaluate(()=>BOARD.open(()=>({})));assert.doesNotMatch(await page.locator('.rb-sign').innerText(),/ESSAY/i);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: import an .ics file, set a tag, remove the file',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),a=await openApp({});const {page}=a;
  try{
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
    await page.locator('#rbSet').click();assert.equal(await page.locator('#rbSet').getAttribute('aria-pressed'),'true');
    await page.locator('#rbFile').setInputFiles({name:'term.ics',mimeType:'text/calendar',buffer:Buffer.from(cal(ics(now+20*MIN,HOUR,'Organic chemistry lab',['LOCATION:Science 3'])))});
    await page.waitForFunction(()=>/OCL/.test(document.querySelector('.rb-big').textContent));
    assert.match(await page.locator('#rbStatus').innerText(),/Imported 1 events/);assert.match(await page.locator('.rb-big').innerText(),/OCL\s*-0:20/);
    await page.locator('#rbTag').fill('ochem');await page.locator('#rbPan [data-act=tag]').click();
    assert.match(await page.locator('.rb-big').innerText(),/OCH\s*-0:20/);
    await page.locator('#rbFile').setInputFiles({name:'bad.ics',mimeType:'text/calendar',buffer:Buffer.from('this is not a calendar')});
    await page.waitForFunction(()=>/No events/.test(document.querySelector('#rbStatus').textContent));
    await page.locator('#rbPan [data-rm]').click();await page.waitForFunction(()=>/RAMP CLEAR/i.test(document.querySelector('.rb-r1').textContent));
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: subscription address is fetched through /api/ics, shown masked, refreshed, and kept out of backups and the page',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),secret='https://calendar.google.com/calendar/ical/me%40example.com/private-ZZSECRETZZ/basic.ics',hits=[];
  let title='Standup';
  const urls=[];const a=await openApp({api:{'/api/ics':(u,req)=>{urls.push(req.method()+' '+u.search+' '+req.headers()['x-flight-timer']);hits.push(JSON.parse(req.postData()).u);return {status:200,type:'text/calendar',body:cal(ics(now+14*MIN,HOUR,title,['LOCATION:Zoom']))}}}});const {page}=a;
  try{
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');await page.locator('#rbSet').click();
    assert.equal(await page.locator('#rbUrl').getAttribute('type'),'password','masked while typing');
    await page.locator('#rbUrl').fill('https://evil.example/a.ics');await page.locator('#rbPan [data-act=saveurl]').click();
    assert.match(await page.locator('#rbStatus').innerText(),/not a Google, Apple or Outlook/);assert.equal(hits.length,0,'refused before any request');
    await page.locator('#rbUrl').fill(secret.replace('https:','webcal:'));await page.locator('#rbPan [data-act=saveurl]').click();
    await page.waitForFunction(()=>/Updated/.test(document.querySelector('#rbStatus').textContent));
    assert.deepEqual(hits,[secret]);assert.deepEqual(urls,['POST  1'],'not in the request URL');assert.match(await page.locator('.rb-big').innerText(),/STA\s*-0:14/);
    const html=await page.content(),txt=await page.locator('#rbPan').innerText();
    assert.ok(!html.includes('ZZSECRETZZ')&&!html.includes('private-'),'the address is not in the page');assert.match(txt,/calendar\.google\.com\/•+/);
    // local only: it is in this device's storage, but not in a backup or the share/move link payload
    const r=await page.evaluate(()=>({own:localStorage.getItem('ft2.board'),bk:JSON.stringify(__ft.backupData()),keep:__ft.KEEP.slice()}));
    assert.ok(r.own.includes('ZZSECRETZZ'));assert.ok(!r.bk.includes('ZZSECRETZZ')&&!r.bk.includes('"board"'));assert.ok(!r.keep.includes('board'));
    // refresh button re-fetches; the 15 minute timer is the same call
    title='Standup moved';await page.locator('#rbPan [data-act=refresh]').click();await page.waitForFunction(()=>/Standup moved/i.test(document.querySelector('.rb-r1').textContent));assert.equal(hits.length,2);
    // a failing relay keeps the last events and says so without showing the address
    await page.route('**/api/ics*',r=>r.fulfill({status:502,contentType:'application/json',body:'{"error":"x"}'}));
    await page.locator('#rbPan [data-act=refresh]').click();await page.waitForFunction(()=>/Could not reach/.test(document.querySelector('#rbStatus').textContent));
    assert.match(await page.locator('.rb-r1').innerText(),/Standup moved/i);assert.ok(!(await page.content()).includes('ZZSECRETZZ'));
    await page.locator('#rbPan [data-act=rmurl]').click();assert.ok(!(await page.evaluate(()=>localStorage.getItem('ft2.board'))).includes('ZZSECRETZZ'));
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: the spoken text changes at most once a minute; reduced motion stops the blinking',timeout:120000,fn:async({openApp,assert})=>{
  const now=Date.now(),a=await openApp({storage:{'ft2.board':{v:1,plan:true,url:'',urlRaw:[],files:[{id:'f',name:'c.ics',at:now,raw:B.parseICS(cal(ics(now+30*MIN-10e3,HOUR,'Seminar')))}],tags:{}}}});const {page}=a;
  try{
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(()=>{window.__off=0;const r=Date.now.bind(Date);Date.now=()=>r()+window.__off;window.__muts=[];});
    await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
    await page.evaluate(()=>{new MutationObserver(m=>window.__muts.push(document.querySelector('#rbLive').textContent)).observe(document.querySelector('#rbLive'),{childList:true,characterData:true,subtree:true})});
    const first=await page.locator('#rbLive').textContent();assert.match(first,/in 30 minutes/);
    await page.evaluate(()=>{window.__off=50e3});await sleep(2600);
    assert.equal(await page.locator('#rbLive').textContent(),first,'50 s later: unchanged (the sign itself may have moved)');
    assert.match(await page.locator('.rb-big').innerText(),/-0:29/,'the sign itself moved on');
    await page.evaluate(()=>{window.__off=65e3});await sleep(2600);
    assert.match(await page.locator('#rbLive').textContent(),/in 29 minutes/);assert.equal(await page.evaluate(()=>window.__muts.length),1);
    // reduced motion: the final-minute blink has no animation
    await page.evaluate(()=>{window.__off=29*60e3+10e3});await sleep(2600);
    assert.equal(await page.evaluate(()=>document.querySelector('.rb-sign').classList.contains('rb-blink')),true);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.rb-cd')).animationName),'none');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: fits phone and desktop in light and dark, with a labelled, keyboard-reachable close button',timeout:180000,fn:async({openApp,assert,shot})=>{
  const now=Date.now(),raw=B.parseICS(cal(ics(now+11.5*MIN,HOUR,'Chemistry lecture',['LOCATION:Science Building, Room 204']),ics(now+95*MIN,HOUR,'Study group'),['UID:ad','DTSTART;VALUE=DATE:'+new Date().toISOString().slice(0,10).replace(/-/g,''),'SUMMARY:Reading week']));
  for(const viewport of ['phone','desktop'])for(const scheme of ['light','dark']){
    const a=await openApp({viewport,scheme,storage:{...(scheme==='dark'?{'ft2.theme':'dark'}:{}),'ft2.board':{v:1,plan:true,url:'',urlRaw:[],files:[{id:'f',name:'c.ics',at:now,raw}],tags:{}}}});const {page}=a;
    try{
      await page.locator('#boardBtn').click();await page.waitForSelector('dialog.rb[open]');
      await page.evaluate(()=>BOARD.open(()=>({fl:{to:'BOS',eta:Date.now()+22.5*60000},wx:{code:'BOS',t:31,w:'Clear',F:true}})));await page.waitForTimeout(300);
      const m=await page.evaluate(()=>{const s=document.querySelector('.rb-sign'),r=s.getBoundingClientRect(),big=document.querySelector('.rb-big');return {sw:s.scrollWidth,cw:s.clientWidth,bw:big.scrollWidth,bc:big.clientWidth,vw:innerWidth,right:r.right}});
      assert.ok(m.sw<=m.cw+1&&m.bw<=m.bc+1&&m.right<=m.vw+1,`no horizontal overflow ${viewport}/${scheme} ${JSON.stringify(m)}`);
      await shot(page,`board-${viewport}-${scheme}`);
      await page.locator('#rbSet').click();await shot(page,`board-panel-${viewport}-${scheme}`);
      await page.keyboard.press('Tab');assert.ok(await page.evaluate(()=>document.activeElement.closest('dialog.rb')!==null),'focus stays inside the board');
      assert.equal(await page.locator('#rbClose').innerText(),'Close');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}}},
];

// run alone: node tests/board.test.mjs  (browser tests need the shared harness: node tests/run-all.mjs board)
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){let pass=0,fail=0;
  for(const t of tests){if(!/^(ics|recurrence|next event|countdown|tags|addresses|\/api\/ics|worker)/.test(t.name))continue;try{await t.fn({assert:(await import('node:assert/strict')).default});pass++;console.log('PASS '+t.name)}catch(e){fail++;console.log('FAIL '+t.name+'\n  '+String(e&&e.stack||e).split('\n').slice(0,6).join('\n  '))}}
  console.log(`\n${pass} passed, ${fail} failed`);if(fail)process.exit(1)}
