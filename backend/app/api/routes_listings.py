from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.exceptions import (
    CaptchaRequired,
    LoginRequired,
    ParseError,
    RateLimited,
    ShopNotAllowed,
)
from app.core.models import Listing, PriceSnapshot
from app.core.platforms import detect_platform, platform_label
from app.core.schemas import (
    ListingPatch,
    ListingResolveRequest,
    ListingResolveResponse,
)
from app.services.edge_bridge import edge_bridge
from app.services.listing_resolution import resolve_with_browser_extension

router = APIRouter()
DbSession = Annotated[Session, Depends(get_db)]


@router.post("/listings/resolve", response_model=ListingResolveResponse)
async def resolve_listing(
    payload: ListingResolveRequest,
) -> ListingResolveResponse:
    platform = detect_platform(payload.url)
    if platform is None:
        raise HTTPException(status_code=422, detail="只支持京东、淘宝、天猫商品链接")

    label = platform_label(platform)

    try:
        info = await resolve_with_browser_extension(platform, payload.url)
    except LoginRequired as exc:
        edge_bridge.mark_login_required(platform)
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except CaptchaRequired as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RateLimited as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ParseError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ShopNotAllowed as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Failed to resolve listing")
        raise HTTPException(status_code=502, detail=f"解析{label}商品失败：{exc}") from exc

    logger.info("Resolved {} link item={} via selected browser extension", platform, info.platform_item_id)

    return ListingResolveResponse(
        platform=info.platform,
        url=info.url,
        title=info.title,
        shop_name=info.shop_name,
        shop_type=info.shop_type,
        platform_item_id=info.platform_item_id,
        platform_sku_id=info.platform_sku_id,
        detected_specs=info.detected_specs,
        evidence=info.evidence,
        decision="allowed",
        decision_reason="商品链接已解析；店铺类型不影响监测",
    )


@router.patch("/listings/{listing_id}")
def update_listing(
    listing_id: int,
    payload: ListingPatch,
    db: DbSession,
) -> dict[str, object]:
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=404, detail="商品链接不存在")

    if payload.status is not None:
        listing.status = payload.status
        if payload.status == "active":
            if listing.platform == "taobao":
                listing.capture_mode = "primary"
            # Clear stale failure records so the consecutive-failure counter
            # starts from zero after a manual resume.
            db.execute(
                delete(PriceSnapshot).where(
                    PriceSnapshot.listing_id == listing_id,
                    PriceSnapshot.status != "ok",
                )
            )
        db.commit()

    return {"id": listing.id, "status": listing.status}


@router.delete("/listings/{listing_id}", status_code=204)
def delete_listing(listing_id: int, db: DbSession) -> None:
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(status_code=404, detail="商品链接不存在")

    db.delete(listing)
    db.commit()
