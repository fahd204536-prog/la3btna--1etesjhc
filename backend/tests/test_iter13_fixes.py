# Iteration 13: re-verify admin banner delete 404 and games reorder 400
import os, requests, pytest
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
@pytest.fixture(scope="module")
def h():
    r = requests.post(f"{BASE}/api/auth/login", json={"email":"owner@leabatna.com","password":"Owner123"})
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}
def test_delete_banner_404(h):
    r = requests.delete(f"{BASE}/api/admin/banners/000000000000000000000000", headers=h)
    assert r.status_code == 404, r.text
def test_reorder_unknown_400(h):
    r = requests.post(f"{BASE}/api/admin/games/reorder", json={"keys":["TEST_unknown_key"]}, headers=h)
    assert r.status_code == 400, r.text
