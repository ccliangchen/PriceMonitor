import type { JSX } from 'react'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Tag,
  Trash2
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/PageHeader'
import { PlatformBadge } from '@/components/PlatformBadge'
import { PriceChart } from '@/components/PriceChart'
import {
  deleteListing,
  deleteProduct,
  fetchListingPrices,
  fetchPrices,
  fetchProduct,
  refreshProduct,
  updateProductMonitoring,
  updateListing
} from '@/lib/api'
import {
  formatDateTime,
  formatPrice,
  platformLabel,
  priceSourceLabel,
  shopTypeLabel,
  statusLabel
} from '@/lib/format'
import type { PriceRange } from '@/lib/types'

const RANGES: Array<{ value: PriceRange; label: string }> = [
  { value: '7d', label: '7 天' },
  { value: '30d', label: '30 天' },
  { value: '90d', label: '90 天' },
  { value: 'all', label: '全部' }
]

interface CouponItem {
  raw?: string
  applied?: boolean
  amount_cents?: number
}

export default function ProductDetail(): JSX.Element {
  const params = useParams<{ productId: string }>()
  const productId = Number(params.productId)
  const validId = Number.isFinite(productId) && productId > 0
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [range, setRange] = useState<PriceRange>('30d')

  const product = useQuery({
    queryKey: ['product', productId],
    queryFn: () => fetchProduct(productId),
    enabled: validId,
    refetchInterval: 5000
  })
  const prices = useQuery({
    queryKey: ['prices', productId, range],
    queryFn: () => fetchPrices(productId, range),
    enabled: validId,
    refetchInterval: 10000
  })
  const listingPrices = useQuery({
    queryKey: ['listing-prices', productId, range],
    queryFn: () => fetchListingPrices(productId, range),
    enabled: validId,
    refetchInterval: 10000
  })
  const refresh = useMutation({
    mutationFn: () => refreshProduct(productId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['product', productId] })
      void queryClient.invalidateQueries({ queryKey: ['prices', productId] })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    }
  })
  const toggle = useMutation({
    mutationFn: (payload: { id: number; status: 'active' | 'paused' }) =>
      updateListing(payload.id, payload.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['product', productId] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    }
  })
  const removeListing = useMutation({
    mutationFn: (listingId: number) => deleteListing(listingId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['product', productId] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['prices', productId] })
      void queryClient.invalidateQueries({ queryKey: ['listing-prices', productId] })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    }
  })
  const monitoring = useMutation({
    mutationFn: (enabled: boolean) => updateProductMonitoring(productId, enabled),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['product', productId] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    }
  })
  const remove = useMutation({
    mutationFn: () => deleteProduct(productId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      navigate('/')
    }
  })

  if (!validId) {
    return (
      <div>
        <PageHeader title="商品详情" />
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          商品编号无效。<Link to="/" className="ml-1 underline">返回仪表盘</Link>
        </div>
      </div>
    )
  }

  if (product.isPending) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        加载商品…
      </div>
    )
  }

  if (product.isError || !product.data) {
    return (
      <div>
        <PageHeader title="商品详情" />
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          商品加载失败，请重试。
          <Link to="/" className="ml-2 underline">返回仪表盘</Link>
        </div>
      </div>
    )
  }

  const data = product.data

  return (
    <div>
      <PageHeader
        title={data.name}
        description={`${data.listing_count} 个链接 · ${statusLabel(data.status)}`}
      >
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          返回
        </Link>
        <Link
          to={`/add?productId=${data.id}`}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          添加链接
        </Link>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending || !data.monitoring_enabled || data.status !== 'active'}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {refresh.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          立即刷新
        </button>
        <button
          type="button"
          onClick={() => monitoring.mutate(!data.monitoring_enabled)}
          disabled={monitoring.isPending}
          className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50 ${
            data.monitoring_enabled
              ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {monitoring.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : data.monitoring_enabled ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {data.monitoring_enabled ? '暂停监测' : '开启监测'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`确定删除“${data.name}”？该商品的监控链接和价格历史也会删除，无法撤销。`)) {
              remove.mutate()
            }
          }}
          disabled={remove.isPending}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
        >
          {remove.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
          删除商品
        </button>
      </PageHeader>

      {!data.monitoring_enabled ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          商品监测已暂停。
        </div>
      ) : null}
      {data.monitoring_enabled && data.status !== 'active' ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          请先恢复或添加监测链接。
        </div>
      ) : null}
      {monitoring.isError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          操作失败，请重试。
        </div>
      ) : null}
      {refresh.isSuccess ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          已排入抓取队列。
        </div>
      ) : null}
      {refresh.isError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          刷新失败，请重试。
        </div>
      ) : null}
      {remove.isError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          删除失败，请重试。
        </div>
      ) : null}
      {removeListing.isError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          链接删除失败，请重试。
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            当前最低价
          </div>
          <div className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            {data.current_price_cents !== null
              ? formatPrice(data.current_price_cents)
              : '等待首次抓取'}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <PlatformBadge platform={data.current_platform} />
            <span>{data.current_shop_name}</span>
            <span>{priceSourceLabel(data.current_source)}</span>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            商品史低
          </div>
          <div className="mt-2 text-xl font-semibold text-emerald-600">
            {data.history_low_cents !== null
              ? formatPrice(data.history_low_cents)
              : '—'}
          </div>
          <div className="mt-2 flex items-center gap-1 text-xs text-slate-500">
            <PlatformBadge platform={data.history_low_platform} />
            <span>{data.history_low_shop_name ?? '所有链接最低'}</span>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            监测链接
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {data.listing_count} 个链接
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {data.listings
              .map((item) => `${platformLabel(item.platform)}/${item.shop_name}`)
              .join('、') || '—'}
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            上次抓取
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {formatDateTime(data.last_checked_at)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {priceSourceLabel(data.current_source)}
          </div>
        </section>
      </div>

      {data.listing_count === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
          这个商品还没有链接。<Link to={`/add?productId=${data.id}`} className="ml-1 font-medium text-slate-900 underline">添加京东、淘宝或天猫商品链接</Link>
        </div>
      ) : null}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">价格曲线</h2>
            <p className="mt-1 text-xs text-slate-500">
              每条链接各有一条价格线，深色汇总线取当时所有链接的最低价。
            </p>
          </div>
          <div className="flex rounded-lg bg-slate-100 p-1">
            {RANGES.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setRange(item.value)}
                className={`rounded-md px-2.5 py-1 text-xs transition ${
                  range === item.value
                    ? 'bg-white font-medium text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4">
          {prices.isPending ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              加载曲线…
            </div>
          ) : (
            <PriceChart
              points={prices.data ?? []}
              series={listingPrices.data ?? []}
            />
          )}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Tag className="h-4 w-4" />
          链接明细
        </div>
        <div className="mt-4 space-y-4">
          {data.listings.map((item) => {
            const itemCoupons = (item.coupon_breakdown ?? []) as CouponItem[]
            const appliedCoupons = itemCoupons.filter((coupon) => coupon.applied)
            const captchaPaused = item.platform !== 'taobao' && item.last_attempt_status === 'captcha'
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-100 bg-slate-50/60 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <PlatformBadge platform={item.platform} />
                      <span className="text-sm font-medium text-slate-900">
                        {item.shop_name}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-500">
                        {shopTypeLabel(item.shop_type)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      状态：{statusLabel(item.status)} · 上次更新：{formatDateTime(item.last_checked_at)}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{item.title}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        toggle.mutate({
                          id: item.id,
                          status: item.status === 'active' ? 'paused' : 'active'
                        })
                      }
                      disabled={
                        toggle.isPending ||
                        item.status === 'verifying' ||
                        captchaPaused
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {item.status === 'active' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {item.status === 'active'
                        ? '暂停监控'
                        : captchaPaused
                          ? '需先验证'
                          : '恢复监控'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `确定删除“${item.shop_name}”的这条链接？该链接的价格历史也会删除，无法撤销。`
                          )
                        ) {
                          removeListing.mutate(item.id)
                        }
                      }}
                      disabled={removeListing.isPending}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      {removeListing.isPending && removeListing.variables === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      删除链接
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      打开商品
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-white p-3">
                    <div className="text-[11px] text-slate-400">当前采纳价</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">
                      {item.effective_price_cents !== null ? formatPrice(item.effective_price_cents) : '等待首次采价'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-3">
                    <div className="text-[11px] text-slate-400">页面预估价</div>
                    <div className="mt-1 text-sm font-medium text-emerald-600">
                      {item.estimated_price_cents !== null
                        ? formatPrice(item.estimated_price_cents)
                        : '暂无页面预估价'}
                    </div>
                  </div>
                </div>

                {item.last_attempt_status && item.last_attempt_status !== 'ok' ? (
                  <div className={`mt-3 rounded-lg border p-3 text-xs leading-5 ${item.last_attempt_status === 'low_confidence' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
                    {item.last_attempt_status === 'low_confidence'
                      ? '本次价格未更新，已保留上次结果。'
                      : '本次更新失败，稍后将重试。'}
                  </div>
                ) : null}

                {item.status === 'verifying' || captchaPaused ? (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <div>
                      {platformLabel(item.platform)}要求重新登录或验证。请在所选浏览器中完成验证后再恢复监控。
                    </div>
                    <Link to="/accounts" className="mt-2 inline-flex rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700">前往账号管理</Link>
                  </div>
                ) : null}

                {appliedCoupons.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {appliedCoupons.map((coupon, index) => (
                      <span
                        key={`${coupon.raw ?? 'coupon'}-${index}`}
                        className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-700"
                      >
                        {coupon.raw ?? '优惠券'}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
