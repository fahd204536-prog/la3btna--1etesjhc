"""Phase 6a — free geocoding proxy (OSM Nominatim: cached, ≤1 req/s) and map-link resolver."""
import asyncio
import re
import time
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException

from server import CurrentUser

router = APIRouter(prefix="/api")
UA = "Leabatna/1.0 (sports activities app; contact: support@leabatna.com)"
_cache: dict = {}
_lock = asyncio.Lock()
_last = [0.0]
COORD = re.compile(r"(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)")


def coords_from_text(text: str) -> Optional[dict]:
    """Plain «lat, lng» or a Google Maps URL with @lat,lng / q=lat,lng / ll=lat,lng / !3d..!4d.."""
    m = re.search(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)", text) or re.search(r"[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)", text) or COORD.search(text)
    if not m:
        return None
    lat, lng = float(m.group(1)), float(m.group(2))
    return {"lat": lat, "lng": lng} if -90 <= lat <= 90 and -180 <= lng <= 180 else None


@router.get("/geo/search")
async def geo_search(q: str, user: CurrentUser):
    # Nominatim matches names, not prefixes like «حي/شارع» — strip them for better hits
    q = re.sub(r"(^|\s)(حي|شارع|طريق|مدينة|محافظة)\s+", " ", q).strip()
    if len(q) < 2:
        return []
    key = q.lower()
    hit = _cache.get(key)
    if hit and hit[0] > time.time() - 86400:
        return hit[1]
    async with _lock:  # Nominatim usage policy: max 1 request per second
        wait = 1.05 - (time.time() - _last[0])
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            async with httpx.AsyncClient(timeout=8, headers={"User-Agent": UA, "Accept-Language": "ar"}) as c:
                r = await c.get("https://nominatim.openstreetmap.org/search",
                                params={"q": q, "format": "jsonv2", "countrycodes": "sa", "accept-language": "ar", "limit": 8})
            r.raise_for_status()
            data = r.json()
        except Exception:
            raise HTTPException(502, "تعذر البحث عن العنوان حالياً، حاول بعد قليل")
        finally:
            _last[0] = time.time()
    out = [{"name": d.get("display_name", ""), "lat": float(d["lat"]), "lng": float(d["lon"])} for d in data]
    _cache[key] = (time.time(), out)
    if len(_cache) > 2000:
        _cache.pop(next(iter(_cache)))
    return out


@router.get("/geo/resolve")
async def geo_resolve(text: str, user: CurrentUser):
    """Coordinates from pasted text/link; short links (maps.app.goo.gl, goo.gl/maps) are followed first."""
    hit = coords_from_text(text)
    if hit:
        return hit
    url = text.strip()
    if re.match(r"^https?://(maps\.app\.goo\.gl|goo\.gl/maps|g\.co/kgs|maps\.google\.|www\.google\.[a-z.]+/maps)", url):
        try:
            async with httpx.AsyncClient(timeout=8, follow_redirects=True, headers={"User-Agent": UA}) as c:
                r = await c.get(url)
            hit = coords_from_text(str(r.url)) or coords_from_text(r.text[:200000])
        except Exception:
            hit = None
        if hit:
            return hit
    raise HTTPException(400, "لم نتعرف على الإحداثيات — الصق «خط العرض، خط الطول» أو رابط Google Maps")
