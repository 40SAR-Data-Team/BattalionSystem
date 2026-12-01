'use client'
import { useEffect, useState } from 'react'

const CHECK_INTERVAL_MS = 5 * 60 * 1000

/** True when /version.json reports a different deploy than this bundle. Offline counts as not stale. */
async function isStale() {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    const { buildId } = await res.json()
    return Boolean(buildId) && buildId !== process.env.NEXT_PUBLIC_BUILD_ID
  } catch {
    return false
  }
}

/**
 * Keeps open tabs on the latest deploy: reloads silently when the tab is hidden or just returned to,
 * shows a reload banner when the user is active (so a half-filled form is not lost).
 */
export function VersionCheck() {
  const [stale, setStale] = useState(false)

  useEffect(() => {
    const check = async () => {
      if (!(await isStale())) return
      if (document.visibilityState === 'visible') setStale(true)
      else location.reload()
    }
    const onVisible = async () => {
      if (document.visibilityState === 'visible' && (await isStale())) location.reload()
    }
    const timer = setInterval(check, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  if (!stale) return null
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-white shadow-lg"
    >
      <span>A new version is available.</span>
      <button
        type="button"
        onClick={() => location.reload()}
        className="rounded-md bg-amber-300 px-3 py-1.5 font-medium text-ink"
      >
        Reload
      </button>
    </div>
  )
}
