import { useMemo, useRef } from "react";

import { reportError } from "@/src/crash";
import { StyleProp, ViewStyle } from "react-native";

import { LEAFLET_CSS, LEAFLET_JS } from "@/src/components/leafletAssets";
import { colors } from "@/src/theme";

export type LatLng = { lat: number; lng: number };
export type MapPin = LatLng & { id: string; label?: string };

export type LeafletMapProps = {
  center: LatLng;
  zoom?: number;
  pins?: MapPin[];
  userLoc?: LatLng | null;
  picker?: boolean;
  picked?: LatLng | null;
  interactive?: boolean;
  satellite?: boolean;
  // Route line drawn between points (e.g. from the user to a venue).
  route?: LatLng[] | null;
  onPick?: (p: LatLng) => void;
  onPinPress?: (id: string) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

function buildHtml(cfg: object) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
<style>${LEAFLET_CSS}</style>
<script>${LEAFLET_JS}</script>
<style>
html,body,#map{margin:0;padding:0;height:100%;width:100%;background:#1a1617}
.dark .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)}
.leaflet-control-attribution{font-size:8px;background:rgba(0,0,0,.55)!important;color:#888}
.leaflet-control-attribution a{color:#aaa}
.pin{width:18px;height:18px;border-radius:50%;background:${colors.brandPrimary};border:3px solid ${colors.brand};box-shadow:0 0 0 4px rgba(217,180,108,.3),0 0 14px rgba(125,26,53,.9)}
.pin.sel{width:22px;height:22px;background:${colors.brand};border-color:${colors.brandPrimary};box-shadow:0 0 0 6px rgba(217,180,108,.35),0 0 20px ${colors.brand}}
.leaflet-tooltip{background:${colors.surfaceTertiary};color:${colors.onSurface};border:1px solid ${colors.brand};font-family:sans-serif;direction:rtl}
.leaflet-tooltip-top:before{border-top-color:${colors.brand}}
#maperr{display:none;position:absolute;top:0;left:0;right:0;bottom:0;z-index:1000;align-items:center;justify-content:center;color:#A0958A;font-family:sans-serif;font-size:14px;text-align:center;padding:24px;direction:rtl}
</style></head><body><div id="map"></div><div id="maperr">تعذر تحميل الخريطة — تحقق من الإنترنت ثم أعد فتح الصفحة</div><script>
var cfg=${JSON.stringify(cfg)};
function post(m){var s=JSON.stringify(m);if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(s)}else{window.parent.postMessage(s,'*')}}
window.onerror=function(msg,src,line,col){post({type:'error',message:String(msg),where:(src||'')+':'+line+':'+col})};
if(typeof L==='undefined'){document.getElementById('maperr').style.display='flex';post({type:'error',message:'Leaflet not loaded'})}
var tileErrors=0;function tileFail(){tileErrors++;if(tileErrors===12)post({type:'error',message:'map tiles failing to load'})}
var it=cfg.interactive!==false;
var map=L.map('map',{zoomControl:false,attributionControl:true,dragging:it,touchZoom:it,scrollWheelZoom:it,doubleClickZoom:it,boxZoom:it,keyboard:it,tap:it}).setView([cfg.center.lat,cfg.center.lng],cfg.zoom||12);
if(cfg.satellite){L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',maxZoom:19}).on('tileerror',tileFail).addTo(map)}
else{document.getElementById('map').className='dark';L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap',maxZoom:19}).on('tileerror',tileFail).addTo(map)}
function icon(sel){return L.divIcon({className:'',html:'<div class="pin'+(sel?' sel':'')+'"></div>',iconSize:[24,24],iconAnchor:[12,12]})}
(cfg.pins||[]).forEach(function(p){var m=L.marker([p.lat,p.lng],{icon:icon(false)}).addTo(map);if(p.label){m.bindTooltip(p.label,{direction:'top',offset:[0,-12]})}m.on('click',function(){post({type:'pin',id:p.id})})});
if(cfg.route&&cfg.route.length>1){var rl=L.polyline(cfg.route.map(function(p){return[p.lat,p.lng]}),{color:'${colors.brand}',weight:5,opacity:.9}).addTo(map);map.fitBounds(rl.getBounds(),{padding:[30,30]})}
if(cfg.userLoc){L.circleMarker([cfg.userLoc.lat,cfg.userLoc.lng],{radius:8,color:'#fff',weight:3,fillColor:'${colors.info}',fillOpacity:1}).addTo(map)}
if(cfg.picker){var pm=null;if(cfg.picked){pm=L.marker([cfg.picked.lat,cfg.picked.lng],{icon:icon(true)}).addTo(map)}
map.on('click',function(e){if(pm){pm.setLatLng(e.latlng)}else{pm=L.marker(e.latlng,{icon:icon(true)}).addTo(map)}post({type:'pick',lat:e.latlng.lat,lng:e.latlng.lng})})}
</script></body></html>`;
}

// html is rebuilt only when the map's view or pins change, never on a pick (the map keeps its own marker).
export function useLeaflet(p: LeafletMapProps) {
  const pickedRef = useRef(p.picked);
  pickedRef.current = p.picked;
  const propsRef = useRef(p);
  propsRef.current = p;
  const pinsKey = JSON.stringify(p.pins ?? []);
  const routeKey = JSON.stringify(p.route ?? null);
  const html = useMemo(
    () =>
      buildHtml({
        center: p.center,
        zoom: p.zoom,
        pins: JSON.parse(pinsKey),
        userLoc: p.userLoc,
        picker: p.picker,
        picked: pickedRef.current,
        interactive: p.interactive,
        satellite: p.satellite,
        route: JSON.parse(routeKey),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.center.lat, p.center.lng, p.zoom, pinsKey, p.userLoc?.lat, p.userLoc?.lng, p.picker, p.interactive, p.satellite, routeKey],
  );
  const handle = (raw: string) => {
    try {
      const m = JSON.parse(raw);
      if (m.type === "pick") propsRef.current.onPick?.({ lat: m.lat, lng: m.lng });
      if (m.type === "pin") propsRef.current.onPinPress?.(m.id);
      if (m.type === "error") reportError(new Error(`Map: ${m.message}`), { screen: m.where ? `map ${m.where}` : "map" });
    } catch {}
  };
  return { html, handle };
}
