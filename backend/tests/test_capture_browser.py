from pathlib import Path

import pytest

from app.services.capture_browser import CaptureBrowserLauncher


@pytest.mark.parametrize(
    ("browser", "command"),
    [("edge", "--new-window"), ("chrome", "--new-window")],
)
async def test_launcher_opens_a_marked_capture_window(
    monkeypatch, tmp_path, browser, command,
):
    launcher = CaptureBrowserLauncher(tmp_path)
    executable = Path(f"C:/{browser}/{browser}.exe")
    spawned = []
    monkeypatch.setattr(launcher, "find_executable", lambda selected: executable)
    monkeypatch.setattr(launcher, "_is_running", lambda selected: False)
    monkeypatch.setattr(launcher, "_spawn", lambda arguments: spawned.append(arguments))

    result = await launcher.launch(browser, "abc123")

    assert result.executable == executable
    assert result.close_window is True
    assert spawned[0][0] == str(executable)
    assert command in spawned[0]
    marker = tmp_path / "capture-abc123.html"
    assert spawned[0][-1] == marker.resolve().as_uri()
    assert marker.is_file()


@pytest.mark.parametrize(
    ("browser", "tab_command"),
    [("edge", None), ("chrome", None)],
)
async def test_launcher_reuses_an_existing_browser_window(
    monkeypatch, tmp_path, browser, tab_command,
):
    launcher = CaptureBrowserLauncher(tmp_path)
    executable = Path(f"C:/{browser}/{browser}.exe")
    spawned = []
    monkeypatch.setattr(launcher, "find_executable", lambda selected: executable)
    monkeypatch.setattr(launcher, "_is_running", lambda selected: True)
    monkeypatch.setattr(launcher, "_spawn", lambda arguments: spawned.append(arguments))

    result = await launcher.launch(browser, "existing123")

    assert result.executable == executable
    assert result.close_window is False
    assert "--new-window" not in spawned[0]
    assert "-new-window" not in spawned[0]
    if tab_command:
        assert tab_command in spawned[0]
    marker = tmp_path / "capture-existing123.html"
    assert spawned[0][-1] == marker.resolve().as_uri()


async def test_launcher_reports_missing_selected_browser(monkeypatch, tmp_path):
    launcher = CaptureBrowserLauncher(tmp_path)
    monkeypatch.setattr(launcher, "find_executable", lambda browser: None)
    with pytest.raises(FileNotFoundError, match="未找到所选浏览器"):
        await launcher.launch("chrome", "token")
