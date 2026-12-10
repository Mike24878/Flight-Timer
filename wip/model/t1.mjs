import world from '../qa/world.mjs'
import fs from 'fs'
const G = JSON.parse(fs.readFileSync('/home/user/Flight-Timer/site/grid.json'))
const us = G.map((c,i)=>[...c,i]).filter(([la,lo])=>la>24&&la<50&&lo>-125&&lo<-66)
const eu = G.map((c,i)=>[...c,i]).filter(([la,lo])=>la>35&&la<60&&lo>-10&&lo<30)
console.log('us',us.length,'eu',eu.length)
const t=Date.now()
const r = await world(new Request('http://x/api/world?c='+us.slice(0,3).map(x=>x[3]).join(',')))
const j = await r.json(); console.log(Date.now()-t, j.n, j.regions, j.failed, j.ac.slice(0,3))
