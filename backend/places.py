"""Place autocomplete: our own venues and academies by name as you type, plus Google Places when a key is set.

Without GOOGLE_MAPS_API_KEY only our venues/academies are suggested while typing, and the app falls back to the
free OSM search (/api/geo/search) when the user presses search — Nominatim's policy forbids as-you-type use.
"""
import math
import os
import re
import time
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException

from server import CurrentUser, db

router = APIRouter(prefix="/api")

GOOGLE_KEY = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
GOOGLE_URL = "https://places.googleapis.com/v1"
_cache: dict = {}

_TASHKEEL = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")
# Letters Arabic users type interchangeably; each matches all its forms in stored names.
_VARIANTS = {"ا": "اأإآ", "ه": "هة", "ي": "يى", "و": "وؤ"}
_FOLD = {c: k for k, v in _VARIANTS.items() for c in v}


def normalize(text: str) -> str:
    text = _TASHKEEL.sub("", text or "").strip().lower()
    text = "".join(_FOLD.get(c, c) for c in text)
    return re.sub(r"\s+", " ", text)


def name_pattern(q: str) -> str:
    """Regex matching q inside a name regardless of hamza/taa-marbuta/alef-maqsura forms and diacritics."""
    out = []
    for ch in normalize(q):
        if ch == " ":
            out.append(r"\s+")
        elif ch in _VARIANTS:
            out.append(f"[{_VARIANTS[ch]}]")
        else:
            out.append(re.escape(ch))
        out.append("[ً-ٰٟـ]*")  # stored names may carry diacritics or tatweel
    return "".join(out)


def km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p = math.pi / 180
    a = 0.5 - math.cos((lat2 - lat1) * p) / 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * (1 - math.cos((lng2 - lng1) * p)) / 2
    return 12742 * math.asin(math.sqrt(a))


async def local_places(q: str, lat: Optional[float], lng: Optional[float], limit: int) -> list:
    rx = {"$regex": name_pattern(q), "$options": "i"}
    out = []
    async for v in db.venues.find({"active": True, "$or": [{"name": rx}, {"district": rx}]},
                                  {"name": 1, "city": 1, "district": 1, "lat": 1, "lng": 1, "sports": 1}).limit(40):
        out.append({"kind": "venue", "id": str(v["_id"]), "name": v["name"], "subtitle": " · ".join(x for x in (v.get("district"), v.get("city")) if x),
                    "lat": v["lat"], "lng": v["lng"], "sports": v.get("sports", [])})
    async for a in db.academies.find({"lat": {"$ne": None}, "name": rx}, {"name": 1, "city": 1, "district": 1, "lat": 1, "lng": 1}).limit(20):
        out.append({"kind": "academy", "id": str(a["_id"]), "name": a["name"], "subtitle": " · ".join(x for x in (a.get("district"), a.get("city")) if x),
                    "lat": a["lat"], "lng": a["lng"]})
    nq = normalize(q)
    for p in out:  # names that start with the query first, then the nearest
        p["_starts"] = 0 if normalize(p["name"]).startswith(nq) else 1
        p["_dist"] = km(lat, lng, p["lat"], p["lng"]) if lat is not None and lng is not None else 0
        if lat is not None and lng is not None:
            p["distance_km"] = round(p["_dist"], 1)
    out.sort(key=lambda p: (p["_starts"], p["_dist"], p["name"]))
    for p in out:
        p.pop("_starts"), p.pop("_dist")
    return out[:limit]


async def google_suggest(q: str, lat: Optional[float], lng: Optional[float], lang: str, session: str) -> list:
    key = (q.lower(), lang, round(lat or 0, 1), round(lng or 0, 1))
    hit = _cache.get(key)
    if hit and hit[0] > time.time() - 3600:
        return hit[1]
    body: dict = {"input": q, "includedRegionCodes": ["sa"], "languageCode": lang}
    if session:
        body["sessionToken"] = session[:64]
    if lat is not None and lng is not None:
        body["locationBias"] = {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": 50000.0}}
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.post(f"{GOOGLE_URL}/places:autocomplete", json=body, headers={"X-Goog-Api-Key": GOOGLE_KEY})
        r.raise_for_status()
        data = r.json()
    except Exception:
        return []  # suggestions are best-effort; our own venues still show
    out = []
    for s in data.get("suggestions", []):
        p = s.get("placePrediction")
        if not p:
            continue
        sf = p.get("structuredFormat") or {}
        out.append({"kind": "place", "id": p["placeId"], "name": (sf.get("mainText") or {}).get("text") or p.get("text", {}).get("text", ""),
                    "subtitle": (sf.get("secondaryText") or {}).get("text", ""), "lat": None, "lng": None})
    _cache[key] = (time.time(), out)
    if len(_cache) > 5000:
        _cache.pop(next(iter(_cache)))
    return out


@router.get("/places/suggest")
async def suggest(q: str, user: CurrentUser, lat: Optional[float] = None, lng: Optional[float] = None,
                  lang: str = "ar", session: str = "", limit: int = 8):
    """As-you-type suggestions. `provider` tells the app whether external suggestions are live ("google") or it should
    use the free search on submit ("osm")."""
    q = q.strip()[:80]
    limit = max(1, min(limit, 10))
    if len(normalize(q)) < 2:
        return {"provider": "google" if GOOGLE_KEY else "osm", "items": []}
    items = await local_places(q, lat, lng, limit)
    if GOOGLE_KEY and len(items) < limit:
        seen = {normalize(i["name"]) for i in items}
        items += [g for g in await google_suggest(q, lat, lng, "en" if lang == "en" else "ar", session) if normalize(g["name"]) not in seen]
    return {"provider": "google" if GOOGLE_KEY else "osm", "items": items[:limit]}


@router.get("/places/details")
async def details(place_id: str, user: CurrentUser, session: str = "", lang: str = "ar"):
    """Coordinates of a Google suggestion (autocomplete results carry none)."""
    if not GOOGLE_KEY:
        raise HTTPException(404, "غير متاح")
    if not re.fullmatch(r"[A-Za-z0-9_\-]{10,300}", place_id):
        raise HTTPException(400, "معرّف غير صالح")
    params = {"languageCode": "en" if lang == "en" else "ar"}
    if session:
        params["sessionToken"] = session[:64]
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.get(f"{GOOGLE_URL}/places/{place_id}", params=params,
                            headers={"X-Goog-Api-Key": GOOGLE_KEY, "X-Goog-FieldMask": "location,displayName,formattedAddress"})
        r.raise_for_status()
        d = r.json()
        loc = d["location"]
    except Exception:
        raise HTTPException(502, "تعذر جلب الموقع حالياً، حاول بعد قليل")
    return {"name": (d.get("displayName") or {}).get("text", ""), "address": d.get("formattedAddress", ""),
            "lat": loc["latitude"], "lng": loc["longitude"]}


def decode_polyline(encoded: str) -> list:
    """Google encoded polyline → [{lat, lng}] (precision 5)."""
    points, idx, lat, lng = [], 0, 0, 0
    while idx < len(encoded):
        for which in (0, 1):
            shift = result = 0
            while True:
                b = ord(encoded[idx]) - 63
                idx += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if which == 0:
                lat += delta
            else:
                lng += delta
        points.append({"lat": lat / 1e5, "lng": lng / 1e5})
    return points


def _valid(lat: float, lng: float) -> bool:
    return -90 <= lat <= 90 and -180 <= lng <= 180


@router.get("/places/route")
async def route(from_lat: float, from_lng: float, to_lat: float, to_lng: float, user: CurrentUser):
    """Driving route between two points (Google Routes API). Without GOOGLE_MAPS_API_KEY, or if Google fails,
    the straight line and the distance as the crow flies are returned with provider "line"."""
    if not (_valid(from_lat, from_lng) and _valid(to_lat, to_lng)):
        raise HTTPException(400, "إحداثيات غير صالحة")
    line = {"provider": "line", "points": [{"lat": from_lat, "lng": from_lng}, {"lat": to_lat, "lng": to_lng}],
            "distance_m": round(km(from_lat, from_lng, to_lat, to_lng) * 1000), "duration_s": None}
    if not GOOGLE_KEY:
        return line
    key = ("route", round(from_lat, 3), round(from_lng, 3), round(to_lat, 3), round(to_lng, 3))
    hit = _cache.get(key)
    if hit and hit[0] > time.time() - 600:
        return hit[1]
    body = {"origin": {"location": {"latLng": {"latitude": from_lat, "longitude": from_lng}}},
            "destination": {"location": {"latLng": {"latitude": to_lat, "longitude": to_lng}}},
            "travelMode": "DRIVE", "routingPreference": "TRAFFIC_AWARE", "languageCode": "ar", "units": "METRIC"}
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.post("https://routes.googleapis.com/directions/v2:computeRoutes", json=body,
                             headers={"X-Goog-Api-Key": GOOGLE_KEY, "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline"})
        r.raise_for_status()
        best = r.json()["routes"][0]
        out = {"provider": "google", "points": decode_polyline(best["polyline"]["encodedPolyline"]),
               "distance_m": best.get("distanceMeters"), "duration_s": int(str(best.get("duration", "0s")).rstrip("s") or 0)}
    except Exception:
        return line  # best-effort: the app still shows the straight line and the distance
    _cache[key] = (time.time(), out)
    return out
