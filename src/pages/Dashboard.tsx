import type { JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, Plus, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/PageHeader'
import { ProductCard } from '@/components/ProductCard'
import { StatusDot } from '@/components/StatusDot'
import {
  fetchAccounts,
  fetchEdgeStatus,
  fetchHealth,
  fetchProducts,
  fetchSettings,
  getAppInfo
} from '@/lib/api'

function StatCard({
  label,
  value,
  hint
}: {
  label: string
  value: string
  hint?: string
}): JSX.Element {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-2 text-lg font-semibold text-slate-900">{value}</div>
      {hint ? <div className="mt-1 text-xs text-slate-500">{hint}</div> : null}
    </section>
  )
}

export default function Dashboard(): JSX.Element {
  const products = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    refetchInterval: 10000
  })
  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: 10000
  })
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: fetchSettings
  })
  const accounts = useQuery({
    queryKey: ['accounts'],
    queryFn: fetchAccounts,
    refetchInterval: 10000
  })
  const edge = useQuery({
    queryKey: ['edge-status'],
    queryFn: fetchEdgeStatus,
    refetchInterval: 10000
  })
  const appInfo = useQuery({
    queryKey: ['app-info'],
    queryFn: getAppInfo,
    staleTime: Infinity,
    retry: false
  })

  const expiredAccounts = accounts.data?.filter((account) => account.status === 'needs_login') ?? []
  const productCount = products.data?.length ?? 0
  const hasProducts = productCount > 0
  const dataDir = health.data?.data_dir ?? appInfo.data?.dataDir ?? '—'

  return (
    <div>
      <PageHeader
        title="仪表盘"
        description="京东、淘宝和天猫商品链接价格监测。刷新史低时通过 ServerChan 推送。"
      >
        <button
          type="button"
          onClick={() => {
            void products.refetch()
            void health.refetch()
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          刷新
        </button>
        <Link
          to="/add"
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          添加商品
        </Link>
      </PageHeader>

      {products.isError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          读取商品失败：
          {products.error instanceof Error ? products.error.message : '未知错误'}
        </div>
      ) : null}

      {expiredAccounts.length > 0 ? (
        <Link to="/accounts" className="mb-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 hover:bg-rose-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>所选浏览器中的{expiredAccounts.map((item) => item.platform === 'jd' ? '京东' : '淘宝 / 天猫').join('、')}登录状态已失效，点击前往账号管理重新登录。</span>
        </Link>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="监控商品"
          value={`${productCount} 个`}
          hint={hasProducts ? '点击卡片查看价格曲线' : '还没有添加商品'}
        />
        <StatCard
          label="采价通道"
          value="浏览器扩展"
          hint={`${({ edge: 'Edge', chrome: 'Google Chrome' } as const)[edge.data?.selected_browser ?? 'edge']} · 京东与淘宝统一通道`}
        />
        <StatCard
          label="轮询间隔"
          value={`${settings.data?.poll_interval_minutes ?? 30} 分钟`}
          hint="可在设置里调整"
        />
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-400">
            <StatusDot tone={health.isError ? 'error' : health.data ? 'ok' : 'idle'} />
            后端状态
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {health.isPending ? '连接中…' : health.isError ? '未连接' : '运行中'}
          </div>
          <div className="mt-1 break-all text-xs text-slate-500" title={dataDir}>
            {dataDir}
          </div>
        </section>
      </div>

      {!hasProducts && !products.isPending ? (
        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-6 text-white">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-white/10 p-2">
              <Smartphone className="h-5 w-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">添加第一个商品</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">
                先建立一个商品，再粘贴京东、淘宝或天猫商品链接并选择归属商品。每条链接独立记录价格，同一商品可跨店铺、跨平台比价。
              </p>
            </div>
          </div>
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <Link
              to="/accounts"
              className="rounded-xl border border-white/10 bg-white/5 p-4 transition hover:bg-white/10"
            >
              <div className="text-xs font-medium text-emerald-300">第一步</div>
              <div className="mt-1 text-sm font-semibold">检查浏览器账号</div>
              <div className="mt-1 text-xs text-slate-400">在所选浏览器登录京东与淘宝</div>
            </Link>
            <Link
              to="/add"
              className="rounded-xl border border-white/10 bg-white/5 p-4 transition hover:bg-white/10"
            >
              <div className="text-xs font-medium text-emerald-300">第二步</div>
              <div className="mt-1 text-sm font-semibold">添加商品</div>
              <div className="mt-1 text-xs text-slate-400">建立商品并逐条添加链接</div>
            </Link>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="text-xs font-medium text-emerald-300">第三步</div>
              <div className="mt-1 text-sm font-semibold">等待抓价</div>
              <div className="mt-1 text-xs text-slate-400">每 30 分钟轮询，刷新史低推送</div>
            </div>
          </div>
          <div className="mt-5 flex items-center gap-2 text-sm text-emerald-300">
            <ArrowRight className="h-4 w-4" />
            当前还没有商品
          </div>
        </section>
      ) : null}

      {products.isPending ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : null}

      {hasProducts ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {products.data?.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      ) : null}

      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-800">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          同一商品可绑定多个京东、淘宝或天猫链接，不限制品类与店铺类型。每条链接分别记录价格，商品史低取所有有效链接中的最低价；价格来自页面展示与可见优惠，实际以下单结算为准。
        </p>
      </div>
    </div>
  )
}
