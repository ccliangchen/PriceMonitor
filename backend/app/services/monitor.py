from __future__ import annotations

import asyncio
import random

from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.base import PriceQuote
from app.core.db import session_scope
from app.core.exceptions import (
    CaptchaRequired,
    LoginRequired,
    ParseError,
    RateLimited,
    ShopNotAllowed,
)
from app.core.models import JobRun, Listing, PriceSnapshot, Product, utcnow
from app.core.platforms import platform_label
from app.core.price_engine import record_product_snapshot, save_price_snapshot
from app.services.edge_bridge import edge_bridge
from app.services.notifications import send_new_low_notification

_automatic_poll_lock = asyncio.Lock()
_manual_poll_lock = asyncio.Lock()
MAX_CONSECUTIVE_FAILURES = 3


async def _fetch_listing_quote(
    listing: Listing,
    *_legacy_args: object,
    enforce_interval: bool = True,
) -> PriceQuote:
    """All platforms use the selected browser extension as the only capture path."""
    if not enforce_interval:
        return await edge_bridge.fetch(listing, enforce_interval=False)
    return await edge_bridge.fetch(listing)


async def poll_all() -> None:
    async with _automatic_poll_lock:
        with session_scope() as db:
            product_ids = list(
                db.scalars(
                    select(Listing.product_id)
                    .join(Product, Listing.product_id == Product.id)
                    .where(Listing.status == "active", Product.monitoring_enabled.is_(True))
                    .distinct()
                ).all()
            )
        for index, product_id in enumerate(product_ids):
            if index > 0:
                delay = random.uniform(20, 40)
                logger.info("Waiting {:.1f}s before polling next product", delay)
                await asyncio.sleep(delay)
            try:
                await _poll_product(product_id, enforce_interval=True)
            except Exception:
                logger.exception("Polling product {} failed", product_id)


async def poll_product(product_id: int) -> None:
    """Run a user-requested refresh without automatic-poll pacing."""
    async with _manual_poll_lock:
        await _poll_product(product_id, enforce_interval=False)


async def _poll_product(product_id: int, *, enforce_interval: bool = True) -> None:
    with session_scope() as db:
        product = db.get(Product, product_id)
        if product is None or not product.monitoring_enabled:
            return
        listings = [item for item in product.listings if item.status == "active"]
        if not listings:
            return

        quotes: list[tuple[Listing, PriceQuote]] = []
        for index, listing in enumerate(listings):
            if index > 0 and enforce_interval:
                delay = random.uniform(20, 40)
                logger.info("Waiting {:.1f}s before polling next listing", delay)
                await asyncio.sleep(delay)
            db.refresh(product)
            if not product.monitoring_enabled:
                break

            label = platform_label(listing.platform)
            if listing.platform == "taobao" and listing.capture_mode != "primary":
                listing.capture_mode = "primary"
                db.commit()
            job = JobRun(
                platform=listing.platform,
                listing_id=listing.id,
                job_type="page_price",
                status="running",
            )
            db.add(job)
            db.commit()

            try:
                quote = await _fetch_listing_quote(
                    listing,
                    enforce_interval=enforce_interval,
                )
                _hold_unconfirmed_jd_drop(db, listing, quote)
                save_price_snapshot(db, listing, quote)
                if quote.status == "ok" and quote.confidence == "high" and not listing.shop_verified:
                    listing.shop_verified = True
                job.status = "ok" if quote.status == "ok" else "failed"
                job.error_message = quote.error
                job.finished_at = utcnow()
                db.commit()
                if quote.status == "ok" and quote.confidence != "low":
                    quotes.append((listing, quote))
                elif quote.status == "ok":
                    job.status = "skipped"
                    job.error_message = quote.error or "低置信度价格，未参与比价"
                    db.commit()
                else:
                    await _maybe_pause_after_failures(db, listing, quote.error)
            except LoginRequired as exc:
                save_price_snapshot(
                    db,
                    listing,
                    PriceQuote(
                        platform=listing.platform,
                        listing_id=listing.id,
                        source="page",
                        effective_price_cents=0,
                        status="login_required",
                        error=str(exc),
                    ),
                )
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                # Do not spend the limited WeChat push quota on login/pause
                # events. The account and job status are visible in the app.
                logger.warning("{} login required while polling listing {}", label, listing.id)
                continue
            except RateLimited as exc:
                _save_failure_snapshot(db, listing, "rate_limited", str(exc))
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                logger.warning(
                    "{} rate limited while polling listing {}; retry on next poll",
                    label,
                    listing.id,
                )
                continue
            except CaptchaRequired as exc:
                if listing.platform != "taobao":
                    listing.status = "paused"
                save_price_snapshot(
                    db,
                    listing,
                    PriceQuote(
                        platform=listing.platform,
                        listing_id=listing.id,
                        source="page",
                        effective_price_cents=0,
                        status="captcha",
                        error=str(exc),
                    ),
                )
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                logger.warning(
                    "{} captcha while polling listing {}; {}",
                    label,
                    listing.id,
                    "retry on next poll" if listing.platform == "taobao" else "paused without push",
                )
                continue
            except ShopNotAllowed as exc:
                listing.status = "paused"
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                logger.warning("Listing {} paused without push: {}", listing.id, exc)
                continue
            except ParseError as exc:
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                _save_failure_snapshot(db, listing, "parse_error", str(exc))
                logger.warning("Parse error for listing {}: {}", listing.id, exc)
                await _maybe_pause_after_failures(db, listing, str(exc))
                continue
            except Exception as exc:
                job.status = "failed"
                job.error_message = str(exc)
                job.finished_at = utcnow()
                db.commit()
                _save_failure_snapshot(db, listing, "error", str(exc))
                logger.exception("Unexpected error polling listing {}", listing.id)
                await _maybe_pause_after_failures(db, listing, str(exc))
                continue

        db.refresh(product)
        if not product.monitoring_enabled or not quotes:
            return

        # Extension page quotes are now the only source eligible for comparison.
        effective = quotes
        if not effective:
            return

        snapshot, new_low, _previous = record_product_snapshot(db, product, effective)
        if not new_low:
            return

        lowest_listing, lowest_quote = min(
            effective, key=lambda item: item[1].effective_price_cents
        )
        try:
            await send_new_low_notification(
                db,
                product,
                lowest_listing,
                lowest_quote,
                snapshot,
            )
        except Exception:
            logger.exception("Failed to send new-low notification")


def _save_failure_snapshot(
    db: Session,
    listing: Listing,
    status: str,
    error: str | None,
) -> None:
    save_price_snapshot(
        db,
        listing,
        PriceQuote(
            platform=listing.platform,
            listing_id=listing.id,
            source="page",
            effective_price_cents=0,
            status=status,  # type: ignore[arg-type]
            error=error,
        ),
    )


def _hold_unconfirmed_jd_drop(db: Session, listing: Listing, quote: PriceQuote) -> None:
    """Wait for the next scheduled poll before trusting an extreme page drop."""
    if (
        listing.platform != "jd"
        or quote.source != "page"
        or quote.status != "ok"
        or quote.confidence == "low"
        or quote.effective_price_cents <= 0
    ):
        return
    recent = db.scalars(
        select(PriceSnapshot)
        .where(
            PriceSnapshot.listing_id == listing.id,
            PriceSnapshot.source == "page",
            PriceSnapshot.status == "ok",
            PriceSnapshot.effective_price_cents > 0,
        )
        .order_by(PriceSnapshot.captured_at.desc(), PriceSnapshot.id.desc())
        .limit(10)
    ).all()
    baseline = next((row for row in recent if row.confidence == "high"), None)
    if baseline is None or quote.effective_price_cents * 10 >= baseline.effective_price_cents * 6:
        return
    quote.confidence = "low"
    logger.warning(
        "JD listing {} page price {} is below 60% of prior high-confidence {}; "
        "not eligible for new-low notifications",
        listing.id,
        quote.effective_price_cents,
        baseline.effective_price_cents,
    )


def _consecutive_failures(db: Session, listing_id: int) -> int:
    statuses = db.scalars(
        select(PriceSnapshot.status)
        .where(PriceSnapshot.listing_id == listing_id)
        .order_by(PriceSnapshot.captured_at.desc(), PriceSnapshot.id.desc())
        .limit(10)
    ).all()
    count = 0
    for status in statuses:
        if status in ("ok", "rate_limited"):
            break
        count += 1
    return count


async def _maybe_pause_after_failures(
    db: Session,
    listing: Listing,
    error: str | None,
) -> None:
    if listing.status != "active":
        return
    if listing.platform == "taobao" and error and "访问异常/降级" in error:
        # A temporary platform response must not permanently disable polling.
        return
    failures = _consecutive_failures(db, listing.id)
    if failures < MAX_CONSECUTIVE_FAILURES:
        return
    listing.status = "paused"
    db.commit()
    # Pause/failure alerts stay in the app logs. WeChat quota is reserved for
    # genuine all-platform historical lows.
    logger.warning(
        "Listing {} paused after {} failures without push: {}",
        listing.id,
        failures,
        error or "未知错误",
    )
