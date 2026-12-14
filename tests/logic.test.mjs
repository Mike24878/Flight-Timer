// Pure helpers reached through window.__ft: routeNote (every case) and fqNorm (Foqos link normalisation).
import {mocks,AP} from './flightmock.mjs';
const A=c=>({code:c,city:AP[c].municipality,ll:[AP[c].longitude,AP[c].latitude]});
export const tests=[
{name:'routeNote: every case',fn:async({openApp,assert})=>{
  const a=await openApp({...mocks([])});const {page}=a;
  try{
    await page.evaluate(()=>window.__ft.loadAirports());
    const res=await page.evaluate(({ORD,SFO,DEN,BOS})=>{const F=window.__ft,S=F.S,n=F.routeNote,cruise={hex:'a1b2c3',cs:'UAL916',lat:41,lon:-95,alt:36000,rate:0,gs:460,trk:270},out={};
      out.none=n(null,cruise,null);
      out.guess=n(null,cruise,{code:'DEN',city:'Denver',ll:DEN.ll});
      out.guessNoCity=n(null,cruise,{code:'DEN',ll:DEN.ll});
      S.routeMismatch={o:ORD,d:BOS,iata:'UA916'};S.mismatchWhy='this plane is heading away from Boston';
      out.mismatch=n(null,cruise,{code:'DEN',city:'Denver',ll:DEN.ll});
      S.routeMismatch={o:ORD,d:BOS,iata:''};out.mismatchCs=n(null,cruise,{code:'DEN',city:'Denver',ll:DEN.ll});
      S.mismatchWhy=null;out.mismatchNoWhy=n(null,cruise,{code:'DEN',city:'Denver',ll:DEN.ll});S.routeMismatch=null;
      out.reverse=n({o:SFO,d:ORD,iata:'UA916',inferred:'reverse'},cruise);
      out.reverseCs=n({o:SFO,d:ORD,iata:'',inferred:'reverse'},cruise);
      out.reverseNone=n({o:SFO,d:ORD,iata:'',inferred:'reverse'},undefined);
      out.stop=n({o:ORD,d:DEN,inferred:'stop',via:{o:ORD,d:SFO}},cruise);
      out.stop2=n({o:DEN,d:SFO,inferred:'stop',via:{o:ORD,d:SFO}},cruise);
      out.stopNoVia=n({o:ORD,d:DEN,inferred:'stop'},cruise);
      S.takeoff={ll:ORD.ll,t:Date.now()-36e5};out.trackTakeoff=n({o:ORD,d:DEN,inferred:'track'},cruise);
      out.trackOther=n({o:BOS,d:DEN,inferred:'track'},cruise);S.takeoff=null;
      out.trackNoTakeoff=n({o:ORD,d:DEN,inferred:'track'},cruise);
      out.two=n({o:ORD,d:SFO,iata:'UA916',srcs:['adsbdb','adsb.lol']},cruise);
      out.one=n({o:ORD,d:SFO,iata:'UA916',srcs:['adsbdb']},cruise);
      out.plain=n({o:ORD,d:SFO,iata:'UA916'},cruise);
      return out},{ORD:A('ORD'),SFO:A('SFO'),DEN:A('DEN'),BOS:A('BOS')});
    assert.deepEqual(res,{none:'',guess:'Probably Denver: descending toward DEN',guessNoCity:'Probably DEN: descending toward DEN',
      mismatch:'Probably Denver: descending toward DEN; the listed UA 916 route doesn’t fit, as this plane is heading away from Boston',
      mismatchCs:'Probably Denver: descending toward DEN; the listed UAL916 route doesn’t fit, as this plane is heading away from Boston',
      mismatchNoWhy:'Probably Denver: descending toward DEN',
      reverse:'Return of the listed UA 916 route',reverseCs:'Return of the listed UAL916 route',reverseNone:'Return of the listed route',
      stop:'One leg of ORD–DEN–SFO',stop2:'One leg of ORD–DEN–SFO',stopNoVia:'',
      trackTakeoff:'Inferred from takeoff at ORD',trackOther:'Inferred from its heading and descent toward DEN',trackNoTakeoff:'Inferred from its heading and descent toward DEN',
      two:'Confirmed by 2 sources',one:'',plain:''});
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'fqNorm: Foqos links are normalised, anything else is refused',fn:async({openApp,assert})=>{
  const a=await openApp({...mocks([])});const {page}=a;
  try{
    const U='3f2504e0-4f89-41d3-9a0c-0305e82c3301',W='https://foqos.app/profile/'+U;
    const good=[[W,W],[U,W],[U.toUpperCase(),W],['https://foqos.app/profile/'+U.toUpperCase(),W],[W+'/',W],['  '+W+'  \n',W],[U+'/',W],['HTTPS://FOQOS.APP/PROFILE/'+U,W]];
    const bad=['',' ','http://foqos.app/profile/'+U,'https://evil.example/profile/'+U,'https://foqos.app.evil.example/profile/'+U,'https://foqos.app/profile/'+U+'?x=1','https://foqos.app/profile/'+U+'#x',
      'https://foqos.app/profile/'+U+'/extra','https://foqos.app/'+U,'foqos.app/profile/'+U,U.slice(0,-1),U+'0',U.replace(/-/g,''),'3f2504e0-4f89-41d3-9a0c-0305e82c330g','javascript:alert(1)//'+U,null,undefined,42,{},[W]];
    const out=await page.evaluate(([g,b])=>({g:g.map(x=>window.__ft.fqNorm(x[0])),b:b.map(x=>window.__ft.fqNorm(x))}),[good,bad]);
    assert.deepEqual(out.g,good.map(x=>x[1]));assert.deepEqual(out.b,bad.map(()=>''));
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
