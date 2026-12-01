import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ParadeState from '@/frontend/components/parade/ParadeState'
import { supabase } from '@/backend/data/client'
import { truncateTestDb, seedTestDb } from '@/tests/fixtures/db'
import { FIXTURE_DATE } from '@/tests/fixtures/exceptions'

beforeAll(async () => {
  const { error } = await supabase.auth.signInWithPassword({
    email: process.env.TEST_SUPABASE_EMAIL!,
    password: process.env.TEST_SUPABASE_PASSWORD!,
  })
  if (error) throw new Error(`Test setup sign-in failed: ${error.message}`)
  await truncateTestDb()
  await seedTestDb()

  // Parade State is always generated for "today" regardless of the duty date
  // selected in the UI, so pin the system clock to FIXTURE_DATE for these tests.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${FIXTURE_DATE}T08:00:00`))
}, 30000)

afterAll(async () => {
  vi.useRealTimers()
  await supabase.auth.signOut()
})

// Navigate to the Duties tab (which has the date picker) and change the date.
// Returns to caller on the Duties tab.
async function setParadeDate(date: string) {
  await userEvent.click(screen.getByRole('radio', { name: 'Duties' }))
  const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement
  fireEvent.change(dateInput, { target: { value: date } })
  await waitFor(() => expect(screen.queryByText('Loading...')).not.toBeInTheDocument(), { timeout: 10000 })
}

// Open the Generate tab and generate with whatever options are selected (First Parade by default).
async function generateReport() {
  await userEvent.click(screen.getByRole('radio', { name: 'Generate' }))
  await userEvent.click(screen.getByRole('button', { name: 'Generate Parade State' }))
}

function presentCount() {
  const ta = { value: document.querySelector('pre')?.textContent ?? '' }
  return Number(ta.value.match(/COMPANY: (\d+)\//)![1])
}

function renderParadeState() {
  const client = new QueryClient()
  return render(
    <QueryClientProvider client={client}>
      <ParadeState company="test" />
    </QueryClientProvider>,
  )
}

// Render ParadeState and land on the Duties tab with FIXTURE_DATE selected.
async function renderOnFixtureDate() {
  renderParadeState()
  await waitFor(() => expect(screen.queryByText('Loading...')).not.toBeInTheDocument(), { timeout: 10000 })
  await setParadeDate(FIXTURE_DATE)
}

describe('ParadeState', () => {
  // ── Exceptions tab ─────────────────────────────────────────────────────

  it('shows fixture exceptions in the Exceptions tab', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))

    await waitFor(() => {
      // Name cell renders "RANK NAME" combined (e.g. "CPT TAN WEI LIANG")
      expect(screen.getByText(/TAN WEI LIANG/)).toBeInTheDocument()
      expect(screen.getByText('Off/Leave')).toBeInTheDocument()
    })
  })

  it('filters exceptions by soldier name using the search bar', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))

    const searchInput = await screen.findByPlaceholderText('Search by name, scope, reason, 4D...')
    await userEvent.type(searchInput, 'TAN WEI')

    await waitFor(() => {
      expect(screen.getByText(/TAN WEI LIANG/)).toBeInTheDocument()
    })
  })

  // ── Duties tab ─────────────────────────────────────────────────────────

  it('shows fixture duty in the Duties tab', async () => {
    await renderOnFixtureDate()
    // Already on Duties tab after renderOnFixtureDate
    // Duty name is rendered with rank prefix via displayName: "LTA LEE JUN WEI"
    // Note: "CDO" and the assignee's name also appear in the week-overview grid
    // above the table, so multiple matches are expected here.

    await waitFor(() => {
      expect(screen.getAllByText('CDO').length).toBeGreaterThan(0)
      expect(screen.getAllByText(/LEE JUN WEI/).length).toBeGreaterThan(0)
    }, { timeout: 10000 })
  })

  // ── Report generation — strength counts ───────────────────────────────

  it('generates report with correct strength: 13 total, 9 present, 4 absent', async () => {
    await renderOnFixtureDate()
    await generateReport()

    await waitFor(() => {
      const textarea = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(textarea.value).toContain('COMPANY: 9/13')
    }, { timeout: 5000 })
  })

  it('Status exception (counts_as_absence=false) does not reduce present count', async () => {
    // GOH RONG HAO has Status, counts_as_absence: false — still 9 present, 4 absent
    await renderOnFixtureDate()
    await generateReport()

    await waitFor(() => {
      const textarea = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(textarea.value).toContain('COMPANY: 9/13')
    }, { timeout: 5000 })

    // GOH RONG HAO should still appear in exceptions list (report textarea also contains this text)
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await waitFor(() => {
      expect(screen.getByRole('cell', { name: /GOH RONG HAO/ })).toBeInTheDocument()
    })
  })

  // ── Absent? checkbox ───────────────────────────────────────────────────

  it('Absent? checkbox defaults per scope in the add-exception form', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))

    const checkbox = screen.getByRole('checkbox', { name: 'Absent?' }) as HTMLInputElement
    expect(checkbox.checked).toBe(true) // scope defaults to Att C

    await userEvent.click(screen.getByRole('radio', { name: 'Status' }))
    expect(checkbox.checked).toBe(false)

    await userEvent.click(screen.getByRole('radio', { name: 'MA' }))
    expect(checkbox.checked).toBe(true)

    await userEvent.click(screen.getByRole('radio', { name: 'Others' }))
    expect(checkbox.checked).toBe(false)
  })

  it('Att C default for Absent? follows Settings > absence_scope_defaults', async () => {
    const { RESET_SETTINGS } = await import('@/tests/fixtures/config')
    await supabase.from('Settings').update({ absence_scope_defaults: { ...RESET_SETTINGS.absence_scope_defaults, 'Att C': false } }).eq('company', 'test')
    try {
      await renderOnFixtureDate()
      await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
      await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))
      expect(screen.getByRole('radio', { name: 'Att C' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Absent?' })).not.toBeChecked()
    } finally {
      await supabase.from('Settings').update(RESET_SETTINGS).eq('company', 'test')
    }
  })

  it('manually toggling Absent? is preserved across scope changes', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))

    const checkbox = screen.getByRole('checkbox', { name: 'Absent?' }) as HTMLInputElement
    expect(checkbox.checked).toBe(true) // Att C default

    await userEvent.click(checkbox) // manually uncheck
    expect(checkbox.checked).toBe(false)

    // MA would normally default to true — manual toggle should stick
    await userEvent.click(screen.getByRole('radio', { name: 'MA' }))
    expect(checkbox.checked).toBe(false)
  })

  it('the checkbox in a read-only exception row is disabled', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))

    const row = (await screen.findByText(/TAN WEI LIANG/)).closest('tr')!
    const checkbox = within(row).getByRole('checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    expect(checkbox).toBeDisabled()
  })

  it('adding an exception with Absent? unchecked does not reduce present count', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))

    const soldierInput = screen.getByPlaceholderText('Search soldier...')
    await userEvent.type(soldierInput, 'NG BOON')
    await userEvent.click(await screen.findByText('NG BOON SENG', {}, { timeout: 5000 }))

    // Att C defaults Absent? to checked — uncheck it
    await userEvent.click(screen.getByRole('checkbox', { name: 'Absent?' }))
    await userEvent.type(screen.getByPlaceholderText('e.g. Flu, Fever'), 'Off')
    // Add form's date fields default to today (not FIXTURE_DATE) — set them explicitly so the
    // new exception is active on the date this test is viewing.
    const dateInputs = document.querySelectorAll('input[type="date"]')
    fireEvent.change(dateInputs[0], { target: { value: FIXTURE_DATE } })
    fireEvent.change(dateInputs[1], { target: { value: FIXTURE_DATE } })
    await userEvent.click(screen.getByRole('button', { name: 'Add Exception' }))

    await waitFor(() => {
      expect(screen.getByText(/NG BOON SENG/)).toBeInTheDocument()
    }, { timeout: 10000 })

    await generateReport()
    await waitFor(() => {
      const textarea = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(textarea.value).toContain('COMPANY: 9/13')
    }, { timeout: 5000 })
  })

  it('includes CDO duty assignment in generated report', async () => {
    await renderOnFixtureDate()
    await generateReport()

    await waitFor(() => {
      const textarea = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(textarea.value).toContain('CDO: LTA LEE JUN WEI')
    }, { timeout: 5000 })
  })

  // ── Exception CRUD workflow ────────────────────────────────────────────

  it('adds an exception for a soldier and present count decreases by 1', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))

    // Open the add-exception form
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))

    // Select soldier via SearchDropdown: type → click suggestion
    const soldierInput = screen.getByPlaceholderText('Search soldier...')
    await userEvent.type(soldierInput, 'CHEN')
    const suggestion = await screen.findByText('CHEN MING ZHI', {}, { timeout: 5000 })
    await userEvent.click(suggestion)

    // Fill reason (scope defaults to Att C)
    const reasonInput = screen.getByPlaceholderText('e.g. Flu, Fever')
    await userEvent.type(reasonInput, 'Annual Leave')

    // Submit
    await userEvent.click(screen.getByRole('button', { name: 'Add Exception' }))

    // CHEN MING ZHI should now appear in exceptions list
    await waitFor(() => {
      expect(screen.getByText(/CHEN MING ZHI/)).toBeInTheDocument()
    }, { timeout: 10000 })

    // Generate report — present drops from 9 to 8
    await generateReport()
    await waitFor(() => {
      const textarea = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(textarea.value).toContain('COMPANY: 8/13')
    }, { timeout: 5000 })
  })

  it('edits an existing exception successfully (regression: "time" column must exist on _Exceptions)', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))

    const row = (await screen.findByText(/TAN WEI LIANG/)).closest('tr')!
    await userEvent.click(within(row).getByTitle('Edit'))

    const reasonInput = screen.getByDisplayValue('Annual Leave')
    await userEvent.clear(reasonInput)
    await userEvent.type(reasonInput, 'Medical Leave')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(screen.getByText('Medical Leave')).toBeInTheDocument()
    }, { timeout: 10000 })
  })

  it('Add Exception button stays disabled until a soldier is picked, then MA can be saved with Location/Reason/Date left blank', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))

    const addButton = screen.getByRole('button', { name: 'Add Exception' })
    expect(addButton).toBeDisabled()

    const soldierInput = screen.getByPlaceholderText('Search soldier...')
    await userEvent.type(soldierInput, 'HO KAI')
    await userEvent.click(await screen.findByText('HO KAI XIANG', {}, { timeout: 5000 }))

    await userEvent.click(screen.getByRole('radio', { name: 'MA' }))

    // Soldier + Scope are the only compulsory fields — Location, Reason,
    // and Date are all left blank here.
    await waitFor(() => expect(addButton).not.toBeDisabled())
    await userEvent.click(addButton)

    await waitFor(() => {
      expect(screen.getByText(/HO KAI XIANG/)).toBeInTheDocument()
    }, { timeout: 10000 })
  })

  it('Exclude Excuse Stay-In counts stay-in Status as absent but keeps the status line', async () => {
    await renderOnFixtureDate()
    await userEvent.click(screen.getByRole('radio', { name: 'Exceptions' }))
    await userEvent.click(screen.getByRole('button', { name: '+ Exception' }))
    await userEvent.type(screen.getByPlaceholderText('Search soldier...'), 'YEO JIA')
    await userEvent.click(await screen.findByText('YEO JIA HENG', {}, { timeout: 5000 }))
    await userEvent.click(screen.getByRole('radio', { name: 'Status' })) // Absent? defaults off; dates default to the viewed date
    await userEvent.type(screen.getByPlaceholderText('e.g. Excuse RMJ, Excuse Uniform'), 'Excuse Stay-In')
    await userEvent.click(screen.getByRole('button', { name: 'Add Exception' }))
    await waitFor(() => expect(screen.getByText('Excuse Stay-In')).toBeInTheDocument(), { timeout: 10000 })

    // Other tests share the DB, so compare against the "No" baseline rather than a fixed count
    await generateReport()
    const before = await waitFor(() => presentCount(), { timeout: 5000 })

    await userEvent.click(screen.getByRole('radio', { name: 'Yes' }))
    await userEvent.click(screen.getByRole('button', { name: 'Generate Parade State' }))
    await waitFor(() => {
      expect(presentCount()).toBe(before - 1)
      expect(({ value: document.querySelector('pre')?.textContent ?? '' }).value).toMatch(/Excuse Stay-In/i)
    }, { timeout: 5000 })
  }, 30000)

  it('navigating the duty date does not change the generated parade report (always uses today)', async () => {
    // ponytail: 30s — renderOnFixtureDate + setParadeDate both hit real Supabase
    await renderOnFixtureDate()
    await generateReport()
    const reportBeforeNav = await waitFor(() => {
      const ta = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(ta.value).toContain('COMPANY:')
      return ta.value
    }, { timeout: 10000 })

    // Change the duty date picker to a different date (setParadeDate navigates to
    // Duties tab internally) — this must have no effect on the generated report,
    // since Parade State is always generated for today regardless of duty date.
    await setParadeDate('2026-01-17')
    await generateReport()
    await waitFor(() => {
      const ta = { value: document.querySelector('pre')?.textContent ?? '' }
      expect(ta.value).toBe(reportBeforeNav)
    }, { timeout: 10000 })
  }, 30000)
})
