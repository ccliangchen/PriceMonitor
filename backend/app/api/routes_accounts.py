from fastapi import APIRouter, HTTPException

from app.core.schemas import AccountResponse, LoginStartedResponse
from app.services.capture_browser import capture_browser_launcher
from app.services.edge_bridge import edge_bridge

router = APIRouter()

PLATFORMS = {
    "jd": (1, "京东", "https://passport.jd.com/new/login.aspx"),
    "taobao": (2, "淘宝 / 天猫", "https://login.taobao.com/member/login.jhtml"),
}


def _ensure_platform(platform: str) -> tuple[int, str, str]:
    value = PLATFORMS.get(platform)
    if value is None:
        raise HTTPException(status_code=404, detail="只支持京东和淘宝账号")
    return value


def _account_response(platform: str) -> AccountResponse:
    account_id, label, _url = _ensure_platform(platform)
    state = edge_bridge.login_status(platform)
    if state is None:
        return AccountResponse(
            id=account_id,
            platform=platform,
            browser=edge_bridge.selected_browser,
            display_name=f"{label}账号",
            status="unknown",
            last_login_at=None,
            checked_at=None,
        )
    return AccountResponse(
        id=account_id,
        platform=platform,
        browser=edge_bridge.selected_browser,
        display_name=state.display_name or f"{label}账号",
        status="logged_in" if state.logged_in else "needs_login",
        last_login_at=state.checked_at if state.logged_in else None,
        checked_at=state.checked_at,
    )


@router.get("/accounts", response_model=list[AccountResponse])
def list_accounts() -> list[AccountResponse]:
    return [_account_response(platform) for platform in ("jd", "taobao")]


@router.post("/accounts/{platform}/login", response_model=LoginStartedResponse)
async def login(platform: str) -> LoginStartedResponse:
    _account_id, label, url = _ensure_platform(platform)
    try:
        await capture_browser_launcher.open_login_page(edge_bridge.selected_browser, url)
    except (FileNotFoundError, OSError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    browser = "Edge" if edge_bridge.selected_browser == "edge" else "Google Chrome"
    return LoginStartedResponse(
        started=True,
        message=f"已在所选 {browser} 打开{label}登录页。登录完成后扩展会自动更新状态。",
    )


@router.post("/accounts/{platform}/check", response_model=AccountResponse)
async def check(platform: str) -> AccountResponse:
    return _account_response(platform)
