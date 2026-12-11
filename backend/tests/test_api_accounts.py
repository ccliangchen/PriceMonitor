from datetime import UTC, datetime

from app.adapters.base import ListingInfo
from app.core.exceptions import RateLimited
from app.services.edge_bridge import BrowserLoginState, edge_bridge


def test_account_list_reports_unknown_until_extension_connects(client):
    response = client.get("/api/v1/accounts")

    assert response.status_code == 200
    accounts = response.json()
    assert [item["platform"] for item in accounts] == ["jd", "taobao"]
    assert all(item["status"] == "unknown" for item in accounts)
    assert all(item["browser"] == "edge" for item in accounts)


def test_account_list_reports_browser_login_state(client, monkeypatch):
    now = datetime.now(UTC)
    monkeypatch.setattr("app.services.edge_bridge.edge_bridge.connected", lambda _: True)
    previous = edge_bridge.login_states.copy()
    try:
        edge_bridge.login_states[("edge", "jd")] = BrowserLoginState(True, "jd-user", now)
        response = client.get("/api/v1/accounts")
        jd = response.json()[0]
        assert jd["status"] == "logged_in"
        assert jd["display_name"] == "jd-user"
    finally:
        edge_bridge.login_states = previous


def test_login_opens_selected_browser_page(client, monkeypatch):
    opened = []

    async def open_page(browser, url):
        opened.append((browser, url))

    monkeypatch.setattr("app.api.routes_accounts.capture_browser_launcher.open_login_page", open_page)
    response = client.post("/api/v1/accounts/jd/login")
    assert response.status_code == 200
    assert opened == [(edge_bridge.selected_browser, "https://passport.jd.com/new/login.aspx")]


def test_jd_resolve_reports_extension_that_did_not_connect_after_start(client, monkeypatch):
    async def unavailable(*_args):
        raise RateLimited("已启动所选浏览器，但京东采价扩展未连接")

    monkeypatch.setattr("app.api.routes_listings.resolve_with_browser_extension", unavailable)
    response = client.post(
        "/api/v1/listings/resolve",
        json={"url": "https://item.jd.com/100.html"},
    )

    assert response.status_code == 409
    assert "已启动所选浏览器" in response.json()["detail"]


def test_resolve_taobao_url_uses_taobao_account(client, monkeypatch):
    async def unavailable(*_args):
        raise RateLimited("已启动所选浏览器，但淘宝采价扩展未连接")

    monkeypatch.setattr("app.api.routes_listings.resolve_with_browser_extension", unavailable)
    response = client.post(
        "/api/v1/listings/resolve",
        json={"url": "https://detail.tmall.com/item.htm?id=100"},
    )

    assert response.status_code == 409
    assert "淘宝" in response.json()["detail"]


def test_resolve_rejects_unknown_platform(client):
    response = client.post(
        "/api/v1/listings/resolve",
        json={"url": "https://example.com/item.htm?id=100"},
    )

    assert response.status_code == 422


def test_resolve_taobao_with_extension_metadata(client, monkeypatch):
    async def fake_extension(platform, url):
        return ListingInfo(
            platform="taobao", url=url, title="iQOO Neo11 12GB+256GB",
            shop_name="iQOO手机官方旗舰店", shop_type="official_flagship",
            platform_item_id="824950233983", platform_sku_id="4403221617613",
            evidence={"official_badge": "true", "shop_brand": "iQOO"},
        )

    monkeypatch.setattr("app.api.routes_listings.resolve_with_browser_extension", fake_extension)

    response = client.post(
        "/api/v1/listings/resolve",
        json={"url": "https://detail.tmall.com/item.htm?id=824950233983"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["platform"] == "taobao"
    assert payload["shop_type"] == "official_flagship"
    assert payload["decision"] == "allowed"
    assert payload["platform_sku_id"] == "4403221617613"


def test_jd_resolve_with_extension_metadata(client, monkeypatch):
    async def fake_extension(platform, url):
        return ListingInfo(
            platform="jd",
            url=url,
            title="iQOO Neo11 至尊版 12GB+512GB",
            shop_name="iQOO京东自营旗舰店",
            shop_type="jd_official_self",
            platform_item_id="100",
            evidence={"self_operated": "true", "shop_brand": "iQOO"},
        )

    monkeypatch.setattr("app.api.routes_listings.resolve_with_browser_extension", fake_extension)

    response = client.post(
        "/api/v1/listings/resolve",
        json={"url": "https://item.jd.com/100.html"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["platform"] == "jd"
    assert payload["shop_type"] == "jd_official_self"
    assert payload["decision"] == "allowed"
    assert payload["detected_specs"] == {}
