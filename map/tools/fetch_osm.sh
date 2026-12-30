#!/bin/bash
# Re-download the OpenStreetMap inputs. Usage: fetch_osm.sh <raw-dir>
set -u
mkdir -p "$1" && cd "$1" || exit 1
q() { # name query
  for _ in 1 2 3 4 5 6; do
    code=$(curl -s -m 180 -A "map-builder/1.0" -o "$1.json" -w '%{http_code}' \
      --data-urlencode "data=$2" https://overpass.kumi.systems/api/interpreter)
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
