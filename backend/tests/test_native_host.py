import base64
import hashlib
import io
import json
from pathlib import Path

import pytest

from app.native_host import EXTENSION_ORIGIN, authorized_caller

ROOT = Path(__file__).resolve().parents[2]


def test_chromium_native_host_manifest_matches_extension_identity():
    extension = json.loads((ROOT / "extension/manifest.json").read_text(encoding="utf-8"))
    chromium = json.loads(
        (ROOT / "backend/packaging/edge-native-host.json").read_text(encoding="utf-8")
    )
    digest = hashlib.sha256(base64.b64decode(extension["key"])).hexdigest()[:32]
    chromium_id = "".join(chr(ord("a") + int(nibble, 16)) for nibble in digest)

    assert chromium_id == EXTENSION_ORIGIN.split("//", 1)[1].strip("/")
    assert chromium["allowed_origins"] == [EXTENSION_ORIGIN]
    assert extension["background"] == {"service_worker": "background.js"}
    assert "browser_specific_settings" not in extension


def test_native_host_rejects_non_chromium_callers():
    assert authorized_caller([EXTENSION_ORIGIN, "--parent-window=0"])
    assert not authorized_caller(["chrome-extension://other-extension/"])
    assert not authorized_caller([
        "com.pricemonitor.jd_edge.json", "pricemonitor@price-monitor.local"
    ])


def test_windows_install_registers_only_edge_and_chrome_hosts():
    installer = (ROOT / "build/installer.nsh").read_text(encoding="utf-8")
    bundle = (ROOT / "electron-builder.yml").read_text(encoding="utf-8")

    assert (
        'WriteRegStr HKCU "Software\\Microsoft\\Edge\\NativeMessagingHosts'
        '\\com.pricemonitor.jd_edge"' in installer
    )
    assert (
        'WriteRegStr HKCU "Software\\Google\\Chrome\\NativeMessagingHosts'
        '\\com.pricemonitor.jd_edge"' in installer
    )
    assert 'WriteRegStr HKCU "Software\\Mozilla\\' not in installer
    assert "backend/com.pricemonitor.jd_edge.json" not in bundle


def test_backend_dispatches_chromium_native_host_invocation(monkeypatch):
    from app.main import main

    expected = [EXTENSION_ORIGIN, "--parent-window=0"]
    monkeypatch.setattr("app.native_host.main", lambda args: 17 if args == expected else 18)
    assert main(expected) == 17


def test_native_host_forwards_only_supported_browser_identity(monkeypatch, tmp_path):
    from app.native_host import relay

    config = tmp_path / "bridge.json"
    config.write_text(json.dumps({"port": 12345, "token": "a" * 64}), encoding="utf-8")
    monkeypatch.setattr("app.native_host.runtime_file", lambda: config)
    requests = []

    def fake_urlopen(request, timeout):
        requests.append(json.loads(request.data))
        return io.BytesIO(b'{"job":null}')

    monkeypatch.setattr("app.native_host.urlopen", fake_urlopen)
    relay({
        "action": "claim", "browser": "chrome", "capabilities": ["jd"],
        "protocol_version": 2,
        "login_status": {"jd": {"logged_in": True, "display_name": "jd-user"}},
    })

    assert requests[0]["browser"] == "chrome"
    assert requests[0]["protocol_version"] == 2
    assert requests[0]["login_status"]["jd"]["display_name"] == "jd-user"
    with pytest.raises(ValueError, match="Invalid capture browser"):
        relay({"action": "claim", "browser": "firefox"})
