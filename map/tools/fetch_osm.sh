#!/bin/bash
# Re-download the OpenStreetMap inputs. Usage: fetch_osm.sh <raw-dir>
set -u
mkdir -p "$1" && cd "$1" || exit 1
q() { # name query
  for _ in 1 2 3 4 5 6; do
    code=$(curl -s -m 180 -A "map-builder/1.0" -o "$1.json" -w '%{http_code}' \
      --data-urlencode "data=$2" https://maps.mail.ru/osm/tools/overpass/api/interpreter)
    [ "$code" = 200 ] && { echo "$1 ok"; return 0; }
    echo "$1 retry ($code)"; sleep 15
  done
  echo "$1 FAILED" >&2; exit 1
}
TT='area["ISO3166-1"="TT"][admin_level=2]->.tt;'
ISLE='10.0,-61.95,10.87,-60.88'
POS='10.625,-61.575,10.720,-61.475'
H='[out:json][timeout:170];'
q coast   "${H}way[natural=coastline](10.0,-62.0,10.9,-60.85);out geom;"
q admin   "${H}${TT}rel(area.tt)[boundary=administrative][admin_level=4];out geom;"
q places  "${H}${TT}node(area.tt)[place~\"^(city|town|village|suburb|neighbourhood|quarter)\$\"];out;"
q roads   "${H}way[highway~\"^(motorway|trunk|primary|secondary)\$\"]($ISLE);out geom;"
q rivers  "${H}way[waterway=river]($ISLE);out geom;"
q nature  "${H}(node[natural=peak]($ISLE);way[leisure=nature_reserve]($ISLE);way[natural=water][name]($ISLE);way[aeroway=aerodrome]($ISLE););out center;"
q pos_bld  "${H}way[building](10.625,-61.575,10.675,-61.475);out geom;"
q pos_bld2 "${H}way[building](10.675,-61.575,10.720,-61.475);out geom;"
q pos_roads "${H}way[highway]($POS);out geom;"
q pos_land "${H}(way[leisure~\"park|pitch|stadium|garden|golf_course|marina\"]($POS);way[landuse]($POS);way[natural~\"water|wood|wetland|scrub|grassland|sand|beach\"]($POS);way[waterway]($POS);way[man_made~\"pier|breakwater\"]($POS);way[amenity~\"parking|school|university|grave_yard|marketplace|hospital\"]($POS);rel[leisure=park]($POS););out geom;"
q pos_poi "${H}(nwr[tourism][name]($POS);nwr[historic][name]($POS);nwr[amenity~\"place_of_worship|theatre|library|hospital|townhall|courthouse|marketplace|university|college|arts_centre|cinema|embassy|ferry_terminal|bus_station\"][name]($POS);nwr[leisure~\"park|stadium|sports_centre\"][name]($POS);nwr[building][name]($POS);node[place]($POS);nwr[shop=mall][name]($POS););out center;"
# Town detail (places, plus streets and buildings for San Fernando and Point Fortin), ferries and infrastructure.
for t in pos:10.628,-61.575,10.718,-61.470 sf:10.232,-61.496,10.332,-61.418 pf:10.138,-61.718,10.208,-61.622; do
  n=${t%%:*}; B=${t#*:}
  if [ $n != pos ]; then
    q ${n}_bld "${H}way[building]($B);out geom;"
    q ${n}_roads "${H}way[highway]($B);out geom;"
    q ${n}_land "${H}(way[leisure~\"park|pitch|stadium|garden|golf_course|marina\"]($B);way[landuse]($B);way[natural~\"water|wood|wetland|scrub|grassland|sand|beach\"]($B);way[waterway]($B);way[man_made~\"pier|breakwater|storage_tank\"]($B);way[amenity~\"parking|school|university|grave_yard|marketplace|hospital\"]($B);rel[leisure=park]($B););out geom;"
  fi
  q ${n}_places "${H}(nwr[name][amenity]($B);nwr[name][shop]($B);nwr[name][tourism]($B);nwr[name][historic]($B);nwr[name][leisure]($B);nwr[name][office]($B);nwr[name][man_made]($B);nwr[name][natural]($B);nwr[name][public_transport]($B);node[highway=bus_stop]($B););out center tags;"
done
# Extra places from Overture Maps (needs: pip install overturemaps).
for t in pos:-61.575,10.628,-61.470,10.718 sf:-61.496,10.232,-61.418,10.332 pf:-61.718,10.138,-61.622,10.208; do
  overturemaps download --bbox="${t#*:}" -f geojson --type=place -o "${t%%:*}_overture.geojson" || exit 1
done
q transit "${H}(rel[route~\"^(bus|ferry|share_taxi)\$\"](10.0,-62.0,10.9,-60.85);way[route=ferry](10.0,-62.0,11.4,-60.4););out geom;"
q infra "${H}(way[man_made=pipeline](10.0,-62.0,10.9,-60.85);way[power=line](10.0,-62.0,10.9,-60.85);way[landuse=industrial](10.0,-62.0,10.9,-60.85);nwr[power=plant](10.0,-62.0,10.9,-60.85);nwr[amenity~\"^(hospital|university|ferry_terminal|bus_station)\$\"](10.0,-62.0,10.9,-60.85););out geom;"
