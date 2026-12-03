# Security hardening regressions: upload content sniffing, payment-return escaping.
# Runs against the live backend like the other suites; needs SEED_DEMO=true (demo owner account).
import os

import requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
JPG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300") + b"\x08" * 64 + bytes.fromhex("ffd9")
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'


def _owner_headers():
    r = requests.post(f"{BASE}/auth/login", json={"email": "owner@leabatna.com", "password": "Owner123"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_upload_rejects_svg_even_with_image_content_type():
    h = _owner_headers()
    for name, ctype in [("a.svg", "image/svg+xml"), ("a.jpg", "image/jpeg"), ("a.png", "image/png")]:
        r = requests.post(f"{BASE}/upload", headers=h, files={"file": (name, SVG, ctype)})
        assert r.status_code == 400, (name, r.text)


def test_upload_serves_with_nosniff():
    h = _owner_headers()
    r = requests.post(f"{BASE}/upload", headers=h, files={"file": ("x.jpg", JPG, "image/jpeg")})
    assert r.status_code == 200, r.text
    g = requests.get(f"{BASE}/files/{r.json()['path']}")
    assert g.status_code == 200 and g.headers["content-type"].startswith("image/jpeg")
    assert g.headers.get("x-content-type-options") == "nosniff"


def test_payment_return_escapes_target():
    evil = 'exp://x"><script>alert(1)</script>'
    r = requests.get(f"{BASE}/payments/return", params={"to": evil, "session_id": "s"})
    assert r.status_code == 200
    assert "<script>alert(1)</script>" not in r.text
