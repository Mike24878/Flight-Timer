# Observed routes (site/routes/obs/)

Callsign -> origin/destination legs that adsb.lol's receivers saw flown between 2026-11-29 and 2026-12-12 (UTC),
with the number of days each leg was seen. Built 2026-12-13 by `scripts/build-observed-routes.mjs` from
ihateflying-opendata (https://github.com/psients/ihateflying-opendata) daily flight files.

Contains information from adsb.lol (https://adsb.lol), (c) adsb.lol contributors, which is made available under the
Open Database License (ODbL) 1.0. The upstream files are a derived database published under ODbL 1.0 by
ihateflying-opendata. Airport positions: OurAirports (public domain), via site/airports.json.

This derived database (every .json file in this folder) is made available under the Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1-0/ . Any rights in individual contents of the database are licensed under
the Database Contents License: https://opendatacommons.org/licenses/dbcl/1-0/

Files: index.json (window, counts, airline list), <AIRLINE ICAO>.json: {from, to, ap: {IATA: [city, lon, lat]},
r: {flight part of the callsign: [[origin IATA, destination IATA, days seen], ...]}}.
