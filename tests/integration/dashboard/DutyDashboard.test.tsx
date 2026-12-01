import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import DutyDashboard from '@/frontend/components/dashboard/DutyDashboard'
import { supabase } from '@/backend/data/client'
import { truncateTestDb, seedTestDb } from '@/tests/fixtures/db'
import { RESET_SETTINGS } from '@/tests/fixtures/config'

beforeAll(async () => {
  const { error } = await supabase.auth.signInWithPassword({
    email: process.env.TEST_SUPABASE_EMAIL!,
    password: process.env.TEST_SUPABASE_PASSWORD!,
  })
  if (error) throw new Error(`Test setup sign-in failed: ${error.message}`)

  await truncateTestDb()
  await seedTestDb()
}, 30000)

afterAll(async () => {
  await supabase.from('Settings').update(RESET_SETTINGS).eq('company', 'test')
  await supabase.auth.signOut()
})

function renderDashboard() {
  const client = new QueryClient()
  return render(
    <QueryClientProvider client={client}>
      <DutyDashboard company="test" />
    </QueryClientProvider>,
  )
}

async function loaded() {
  await waitFor(() => expect(screen.queryByText('Loading...')).not.toBeInTheDocument(), { timeout: 10000 })
}

// Name cells read "<RANK> <NAME>" — match the name at the end of the cell
const nameCell = (name: string) => new RegExp(` ${name}$`)

function pointsFor(name: string) {
  const row = screen.getByText(nameCell(name)).closest('tr')!
  const cells = row.querySelectorAll('td')
  return cells[cells.length - 1].textContent
}

describe('DutyDashboard', () => {
  it('leaderboard reflects seeded duty points and excludes soldiers ineligible for every duty', async () => {
    renderDashboard()
    await loaded()

    expect(pointsFor('LEE JUN WEI')).toBe('1')   // CDO duty
    expect(pointsFor('WONG KAH MENG')).toBe('2') // CDS duty + RG1 guard duty, both Thu ×1
    expect(pointsFor('YEO JIA HENG')).toBe('1')  // COS duty
    expect(pointsFor('HO KAI XIANG')).toBe('1')  // PDS1 duty
    // ONG JUN SHENG (REC) is ineligible for every duty type — excluded entirely
    expect(screen.queryByText(nameCell('ONG JUN SHENG'))).not.toBeInTheDocument()
  })

  it('filter pill narrows the leaderboard to soldiers eligible for that duty type', async () => {
    renderDashboard()
    await loaded()

    await userEvent.click(screen.getByRole('radio', { name: 'CDO' }))

    expect(screen.getByText(nameCell('LEE JUN WEI'))).toBeInTheDocument()   // LTA — CDO-eligible
    // WONG KAH MENG (1SG) is not CDO-eligible (Officers only)
    expect(screen.queryByText(nameCell('WONG KAH MENG'))).not.toBeInTheDocument()
  })

  it('a custom duty_base_weights value from Settings is reflected in the leaderboard', async () => {
    await supabase.from('Settings').update({
      duty_base_weights: { ...RESET_SETTINGS.duty_base_weights, CDO: 3 },
    }).eq('company', 'test')

    renderDashboard()
    await loaded()

    await waitFor(() => expect(pointsFor('LEE JUN WEI')).toBe('3'))

    await supabase.from('Settings').update(RESET_SETTINGS).eq('company', 'test')
  })

  it('folds soldiers with no points behind a toggle', async () => {
    renderDashboard()
    await loaded()

    // LIM ZHEN HAO (CPL) is COS-eligible but holds no duty
    expect(screen.queryByText(nameCell('LIM ZHEN HAO'))).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /No points \(\d+\)/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(pointsFor('LIM ZHEN HAO')).toBe('0')
    expect(pointsFor('LEE JUN WEI')).toBe('1') // soldiers with points still listed

    await userEvent.click(toggle)
    expect(screen.queryByText(nameCell('LIM ZHEN HAO'))).not.toBeInTheDocument()
  })

  it('hides soldiers not tracked for duty, even with points, and shows them again once tracked', async () => {
    const track = (on: boolean) => supabase.from('NominalRoll').update({ duty_tracked: on }).eq('company', 'test').eq('name', 'LEE JUN WEI')
    try {
      expect((await track(false)).error).toBeNull()
      const { unmount } = renderDashboard()
      await loaded()
      expect(screen.getByText(nameCell('WONG KAH MENG'))).toBeInTheDocument()
      expect(screen.queryByText(nameCell('LEE JUN WEI'))).not.toBeInTheDocument()
      unmount()

      expect((await track(true)).error).toBeNull()
      renderDashboard()
      await loaded()
      expect(pointsFor('LEE JUN WEI')).toBe('1')
    } finally {
      await track(true)
    }
  })
})

