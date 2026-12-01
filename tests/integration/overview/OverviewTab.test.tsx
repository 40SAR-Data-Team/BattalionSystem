import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import OverviewTab from '@/frontend/components/overview/OverviewTab'
import { SoldierRepository } from '@/backend/data/repositories/SoldierRepository'
import { supabase } from '@/backend/data/client'
import { resetTestDb } from '@/tests/fixtures/db'
import { FIXTURE_DATE } from '@/tests/fixtures/exceptions'

// Fixture soldiers have no 4D, so give three troopers a bunk on the roll (commanders are never counted)
beforeAll(async () => {
  await resetTestDb()
  const roll = new SoldierRepository('test')
  for (const name of ['LIM ZHEN HAO', 'YEO JIA HENG', 'GOH RONG HAO']) await roll.update(name, { bunk: 'trooper bunk' })
}, 30000)
afterAll(async () => {
  await resetTestDb()
  await supabase.auth.signOut()
}, 30000)

describe('OverviewTab', () => {
  it('counts the bunk from an absence, keeps COS in, and marks an untick as ❌️', async () => {
    render(<QueryClientProvider client={new QueryClient()}><OverviewTab company="test" /></QueryClientProvider>)
    fireEvent.change(await screen.findByLabelText('Date', {}, { timeout: 10000 }), { target: { value: FIXTURE_DATE } })

    const msg = await screen.findByText(/STRENGTH CAA 150126/, {}, { timeout: 10000 })
    await waitFor(() => expect(msg.textContent).toContain('*TROOPER BUNK (2/3)*'))
    expect(msg.textContent).toMatch(/LIM ZHEN HAO - MA/)
    expect(msg.textContent).not.toMatch(/YEO JIA HENG/)
    expect(screen.getByText('Company').nextElementSibling?.textContent).toBe('2/3')

    await userEvent.click(screen.getByRole('checkbox', { name: /GOH RONG HAO/ }))
    await waitFor(() => expect(msg.textContent).toContain('*TROOPER BUNK (1/3)*'))
    expect(msg.textContent).toMatch(/GOH RONG HAO - ❌️/)
  })

  it('notes a non-absent exception beside the name, keeps them in, and wraps a long note', async () => {
    const { error } = await supabase.from('Exceptions').insert([
      { company: 'test', name: 'YEO JIA HENG', scope: 'Others', reason: 'Covering Medic', start: FIXTURE_DATE, end: FIXTURE_DATE, counts_as_absence: false },
      { company: 'test', name: 'YEO JIA HENG', scope: 'Status', reason: 'Excuse Boots, Excuse Heavy Load, Excuse Uniform', start: FIXTURE_DATE, end: FIXTURE_DATE, counts_as_absence: false },
    ])
    expect(error).toBeNull()

    render(<QueryClientProvider client={new QueryClient()}><OverviewTab company="test" /></QueryClientProvider>)
    fireEvent.change(await screen.findByLabelText('Date', {}, { timeout: 10000 }), { target: { value: FIXTURE_DATE } })

    const box = await screen.findByRole('checkbox', { name: /YEO JIA HENG/ }, { timeout: 10000 })
    const note = await waitFor(() => {
      const el = box.closest('label')!.querySelector('span:last-child')!
      expect(el.textContent).toBe('COS, Covering Medic, Status - Excuse Boots, Excuse Heavy Load, Excuse Uniform')
      return el
    }, { timeout: 10000 })
    expect(box).toBeChecked()
    expect(note.className).toContain('break-words')
    expect(note.className).not.toContain('shrink-0')

    const msg = await screen.findByText(/STRENGTH CAA 150126/)
    expect(msg.textContent).not.toMatch(/YEO JIA HENG|Covering Medic/)
  })

  it('shows no note for a soldier with nothing keyed', async () => {
    render(<QueryClientProvider client={new QueryClient()}><OverviewTab company="test" /></QueryClientProvider>)
    // A day with no exceptions, duties or marks
    fireEvent.change(await screen.findByLabelText('Date', {}, { timeout: 10000 }), { target: { value: '2026-02-01' } })
    const box = await screen.findByRole('checkbox', { name: /GOH RONG HAO/ }, { timeout: 10000 })
    // Only the checkbox and the name: an empty note is not rendered
    await waitFor(() => expect(box.closest('label')!.querySelectorAll('span')).toHaveLength(1))
  })
})
