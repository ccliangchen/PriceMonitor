from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from loguru import logger


@dataclass(frozen=True)
class CaptureLaunch:
    executable: Path
    close_window: bool


class CaptureBrowserLauncher:
    """Start the user's selected browser only when the extension is offline."""

    def __init__(self, bootstrap_dir: Path | None = None) -> None:
        self._launch_lock = asyncio.Lock()
        self.bootstrap_dir = bootstrap_dir or Path(tempfile.gettempdir()) / "PriceMonitorCapture"

    @staticmethod
    def _candidates(browser: str) -> list[Path]:
        program_files = Path(os.environ.get("PROGRAMFILES", "C:/Program Files"))
        program_files_x86 = Path(os.environ.get("PROGRAMFILES(X86)", "C:/Program Files (x86)"))
        local_app_data = Path(os.environ.get("LOCALAPPDATA", "C:/Users/Default/AppData/Local"))
        if browser == "edge":
            return [
                Path(path) for path in filter(None, [shutil.which("msedge.exe"), shutil.which("msedge")])
            ] + [
                program_files_x86 / "Microsoft/Edge/Application/msedge.exe",
                program_files / "Microsoft/Edge/Application/msedge.exe",
                local_app_data / "Microsoft/Edge/Application/msedge.exe",
            ]
        if browser == "chrome":
            return [
                Path(path) for path in filter(None, [shutil.which("chrome.exe"), shutil.which("chrome")])
            ] + [
                program_files / "Google/Chrome/Application/chrome.exe",
                program_files_x86 / "Google/Chrome/Application/chrome.exe",
                local_app_data / "Google/Chrome/Application/chrome.exe",
            ]
        raise ValueError("Unsupported capture browser")

    def find_executable(self, browser: str) -> Path | None:
        return next((path for path in self._candidates(browser) if path.is_file()), None)

    def _bootstrap_url(self, bootstrap_token: str) -> str:
        self.bootstrap_dir.mkdir(parents=True, exist_ok=True)
        marker = self.bootstrap_dir / f"capture-{bootstrap_token}.html"
        marker.write_text(
            "<!doctype html><meta charset='utf-8'><title>PriceMonitor 采价窗口</title>",
            encoding="utf-8",
        )
        return marker.resolve().as_uri()

    @staticmethod
    def _is_running(executable: Path) -> bool:
        """Return whether the selected browser already has a running process."""
        if os.name != "nt":
            return False
        try:
            import ctypes
            from ctypes import wintypes

            class ProcessEntry(ctypes.Structure):
                _fields_ = [
                    ("dwSize", wintypes.DWORD),
                    ("cntUsage", wintypes.DWORD),
                    ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t),
                    ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", wintypes.LONG),
                    ("dwFlags", wintypes.DWORD),
                    ("szExeFile", wintypes.WCHAR * 260),
                ]

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
            kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
            kernel32.Process32FirstW.argtypes = [
                wintypes.HANDLE, ctypes.POINTER(ProcessEntry)
            ]
            kernel32.Process32FirstW.restype = wintypes.BOOL
            kernel32.Process32NextW.argtypes = [
                wintypes.HANDLE, ctypes.POINTER(ProcessEntry)
            ]
            kernel32.Process32NextW.restype = wintypes.BOOL
            kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
            kernel32.CloseHandle.restype = wintypes.BOOL

            snapshot = kernel32.CreateToolhelp32Snapshot(0x00000002, 0)
            invalid_handle = ctypes.c_void_p(-1).value
            if snapshot == invalid_handle:
                return False
            try:
                entry = ProcessEntry()
                entry.dwSize = ctypes.sizeof(ProcessEntry)
                if not kernel32.Process32FirstW(snapshot, ctypes.byref(entry)):
                    return False
                target = executable.name.casefold()
                while True:
                    if entry.szExeFile.casefold() == target:
                        return True
                    if not kernel32.Process32NextW(snapshot, ctypes.byref(entry)):
                        return False
            finally:
                kernel32.CloseHandle(snapshot)
        except (AttributeError, OSError, ValueError):
            logger.warning("Could not inspect running browser processes")
            return False

    async def launch(self, browser: str, bootstrap_token: str) -> CaptureLaunch:
        """Open a marked tab, creating a temporary window only when necessary."""
        async with self._launch_lock:
            executable = self.find_executable(browser)
            if executable is None:
                raise FileNotFoundError(f"未找到所选浏览器：{browser}")
            marker = self._bootstrap_url(bootstrap_token)
            already_running = await asyncio.to_thread(self._is_running, executable)
            if already_running:
                arguments = [str(executable), "--no-first-run", marker]
            else:
                arguments = [
                    str(executable), "--new-window", "--start-minimized",
                    "--no-first-run", marker,
                ]
            await asyncio.to_thread(self._spawn, arguments)
            close_window = not already_running
            logger.info(
                "Opened {} price capture {}",
                browser,
                "temporary window" if close_window else "tab in existing window",
            )
            return CaptureLaunch(executable=executable, close_window=close_window)

    async def open_login_page(self, browser: str, url: str) -> None:
        """Open a visible login page in the selected everyday browser."""
        executable = self.find_executable(browser)
        if executable is None:
            raise FileNotFoundError(f"未找到所选浏览器：{browser}")
        await asyncio.to_thread(
            self._spawn_visible,
            [str(executable), "--no-first-run", url],
        )

    @staticmethod
    def _spawn_visible(arguments: list[str]) -> None:
        creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen(
            arguments,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=creationflags,
        )

    @staticmethod
    def _spawn(arguments: list[str]) -> None:
        creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        startupinfo = None
        if os.name == "nt":
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = getattr(subprocess, "SW_SHOWMINNOACTIVE", 7)
        subprocess.Popen(
            arguments,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=creationflags,
            startupinfo=startupinfo,
        )


capture_browser_launcher = CaptureBrowserLauncher()
