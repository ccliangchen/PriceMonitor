import type { JSX } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, LogIn, RefreshCw } from 'lucide-react'

import { PageHeader } from '@/components/PageHeader'
import { checkAccount, fetchAccounts, fetchEdgeStatus, fetchSettings, startLogin, updateSettings } from '@/lib/api'
import { statusLabel } from '@/lib/format'
import type { Account, CaptureBrowser } from '@/lib/types'

const BROWSERS: Array<{ key: CaptureBrowser; label: string }> = [
  { key: 'edge', label: 'Edge' },
  { key: 'chrome', label: 'Google Chrome' }
]

const PLATFORMS = [
  { key: 'jd', label: '京东', note: '在所选浏览器中登录京东账号' },
  { key: 'taobao', label: '淘宝 / 天猫', note: '淘宝与天猫共用所选浏览器的淘宝登录态' }
] as const

function statusStyle(status: Account['status'] | undefined): string {
  if (status === 'logged_in') return 'bg-emerald-50 text-emerald-700'
  if (status === 'needs_login') return 'bg-rose-50 text-rose-700'
  return 'bg-amber-50 text-amber-700'
}

function PlatformCard({ platform, account }: {
  platform: (typeof PLATFORMS)[number]
  account: Account | undefined
}): JSX.Element {
  const queryClient = useQueryClient()
  const login = useMutation({
    mutationFn: () => startLogin(platform.key),
    onSuccess: () => {
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['accounts'] }), 1500)
    }
  })
  const check = useMutation({
    mutationFn: () => checkAccount(platform.key),
    onSuccess: (data) => queryClient.setQueryData<Account[]>(['accounts'], (current) =>
      (current ?? []).map((item) => item.platform === data.platform ? data : item))
  })

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">{platform.label}</h2>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle(account?.status)}`}>
              {account ? statusLabel(account.status) : '加载中'}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">{platform.note}</p>
          <p className="mt-2 text-xs text-slate-500">浏览器账号：{account?.display_name ?? '—'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => check.mutate()} disabled={check.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {check.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            刷新状态
          </button>
          <button type="button" onClick={() => login.mutate()} disabled={login.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
            {login.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            {account?.status === 'logged_in' ? '切换 / 重新登录' : '在浏览器中登录'}
          </button>
        </div>
      </div>
      {account?.status === 'unknown' ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          暂未检测到登录状态。
        </div>
      ) : null}
      {account?.status === 'needs_login' ? (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          所选浏览器中的{platform.label}登录态已失效，请重新登录。
        </div>
      ) : null}
      {login.isSuccess ? <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{login.data.message}</div> : null}
      {login.isError ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">操作失败，请重试。</div> : null}
    </section>
  )
}

export default function Accounts(): JSX.Element {
  const queryClient = useQueryClient()
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: fetchAccounts, refetchInterval: 5000 })
  const edge = useQuery({ queryKey: ['edge-status'], queryFn: fetchEdgeStatus, refetchInterval: 5000 })
  const settings = useQuery({ queryKey: ['settings'], queryFn: fetchSettings })
  const switchBrowser = useMutation({
    mutationFn: (browser: CaptureBrowser) => updateSettings({ capture_browser: browser }),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings'], data)
      void queryClient.invalidateQueries({ queryKey: ['edge-status'] })
      void queryClient.invalidateQueries({ queryKey: ['accounts'] })
    }
  })
  const selectedBrowser = settings.data?.capture_browser ?? edge.data?.selected_browser ?? 'edge'
  return (
    <div>
      <PageHeader title="账号管理" description="管理京东、淘宝和天猫的登录状态。">
        <button type="button" onClick={() => void accounts.refetch()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <RefreshCw className="h-4 w-4" />刷新状态
        </button>
      </PageHeader>

      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">选择登录与采价浏览器</h2>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${edge.data?.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {edge.data?.connected ? '扩展在线' : '等待浏览器启动'}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600">选择一个用于登录和价格监测的浏览器。</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {BROWSERS.map((browser) => (
              <button key={browser.key} type="button" aria-pressed={selectedBrowser === browser.key}
                onClick={() => switchBrowser.mutate(browser.key)} disabled={switchBrowser.isPending || settings.isPending}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition disabled:opacity-50 ${selectedBrowser === browser.key ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {browser.label}
              </button>
            ))}
          </div>
        </section>

        {PLATFORMS.map((platform) => <PlatformCard key={platform.key} platform={platform} account={accounts.data?.find((item) => item.platform === platform.key)} />)}
      </div>

    </div>
  )
}
