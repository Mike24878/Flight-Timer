// Adds an IANA time zone (8th column) to site/airports.json from each airport's coordinates.
// Run: npm i tz-lookup@6 (anywhere on NODE_PATH), then node scripts/add-airport-timezones.cjs
const fs = require('fs'), path = require('path'), tz = require('tz-lookup')
const file = path.join(__dirname, '..', 'site', 'airports.json')
const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
let n = 0
for (const r of rows) { try { r[7] = tz(r[2], r[3]); n++ } catch (e) { r[7] = '' } }
fs.writeFileSync(file, JSON.stringify(rows))
console.log(`${n}/${rows.length} airports have a time zone`)
