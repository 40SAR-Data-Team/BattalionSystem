'use client'

import { useMemo, useState } from 'react'
import type { Soldier } from '@/shared/types'
import type { Company } from '@/shared/companies'
import { isOnStrength, soldierKeyOf } from '@/backend/domain/exceptions/active'
import { isCommander } from '@/shared/ranks'
import { buildBunks, generateBunkMessage, strength, NO_REASON } from '@/backend/domain/overview/bunks'
import { OverviewMarkRepository } from '@/backend/data/repositories/OverviewMarkRepository'
import { combine, useDuties, useExceptions, useOverviewMarks, useSettingsQuery, useSoldiers, useWrite } from '@/frontend/hooks/queries'
import { nowSGTime, todaySGDate } from '@/shared/dates'
import { applyExcludeStayIn } from '@/backend/domain/parade/exception-table'
import { Segmented } from '@/frontend/components/ui/segmented'
import MessageBox from '@/frontend/components/shared/MessageBox'
import { Checkbox, Field, Input } from '@/frontend/components/ui/fields'
import { Banner, Card, Empty, Loading, PageHeader, SectionTitle } from '@/frontend/components/ui/layout'

/**
 * Overview: bunk-by-bunk strength for a parade. Reasons come from exceptions and duties;
 * untick anyone else who is out to mark them ❌️. The message lists only who is out.
 */
export default function OverviewTab({ company }: { company: Company }) {
  const [date, setDateState] = useState(todaySGDate())
  const soldiersQ = useSoldiers(company)
  const exceptionsQ = useExceptions(company)
  const dutiesQ = useDuties(company, date, date)
  const settingsQ = useSettingsQuery(company)
  const marksQ = useOverviewMarks(company, date)
  const { loading, error } = combine(soldiersQ, exceptionsQ, dutiesQ, settingsQ, marksQ)
  const settings = settingsQ.data
  const soldiers = useMemo(() => soldiersQ.data ?? [], [soldiersQ.data])
  const exceptions = useMemo(() => exceptionsQ.data ?? [], [exceptionsQ.data])
  const duties = useMemo(() => dutiesQ.data ?? [], [dutiesQ.data])
  const { run } = useWrite(company)
  // Marks are shared by every device; each belongs to one date
  const marks = useMemo(() => marksQ.data ?? [], [marksQ.data])
  const markedOut = useMemo(() => new Set(marks.filter((m) => m.kind === 'out').map((m) => m.key)), [marks])
  const markedPresent = useMemo(() => new Set(marks.filter((m) => m.kind === 'present').map((m) => m.key)), [marks])
  const [excludeStayIn, setExcludeStayIn] = useState(false)
  const paradeTime = nowSGTime()
  const setDate = setDateState
  const groups = useMemo(
    () => buildBunks(soldiers, applyExcludeStayIn(exceptions, excludeStayIn), duties, date, markedOut, settings?.overview.out_scopes ?? [], markedPresent),
    [soldiers, exceptions, excludeStayIn, duties, date, markedOut, markedPresent, settings],
  )
  const counted = groups.reduce((n, g) => n + g.bunks.reduce((m, b) => m + b.members.length, 0), 0)
  const uncounted = soldiers.filter((s) => isOnStrength(s) && !isCommander(s)).length - counted

  /** Ticks or unticks a soldier. With a keyed reason it flags them present despite it instead. */
  function toggle(s: Soldier, keyed: boolean) {
    const key = soldierKeyOf(s)
    const kind = keyed ? 'present' : 'out'
    const repo = new OverviewMarkRepository(company)
    run(() => ((keyed ? markedPresent : markedOut).has(key) ? repo.clear(date, key) : repo.set({ date, key, kind })))
  }

  if (loading || !settings) return <Loading />

  return (
    <div className="space-y-5">
      <PageHeader
        title="Overview"
        subtitle={<>
          Trooper strength by bunk. Untick anyone out of the bunk without a reason keyed.
          {uncounted > 0 && ` ${uncounted} soldier${uncounted === 1 ? '' : 's'} with no bunk or 4D not counted.`}
        </>}
      />

      {error && <Banner>{error}</Banner>}

      <div className="max-w-xs">
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Segmented
        label="Excuse stay-in personnel"
        value={excludeStayIn}
        onChange={setExcludeStayIn}
        options={[{ value: false, label: 'No' }, { value: true, label: 'Yes' }]}
      />

      {groups.length === 0 && <Empty>No soldier has a bunk yet. Add 4Ds or bunks in the Nominal Roll.</Empty>}

      {groups.length > 0 && (
        <Card className="p-3 space-y-1">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold text-ink">Company</span>
            <span className="text-lg font-semibold text-ink">{strength(groups.flatMap((g) => g.bunks.flatMap((b) => b.members)))}</span>
          </div>
          {groups.map((g) => (
            <div key={g.platoon ?? 'other'} className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <span className="font-semibold text-ink">{g.platoon ?? 'Other'}</span>
              <span className="text-ink">{strength(g.bunks.flatMap((b) => b.members))}</span>
              <span className="text-ink-60">
                {g.bunks.map((b) => `${g.platoon ? b.label.replace(/^PLT \S+ BUNK /, 'B') : b.label} ${strength(b.members)}`).join(' · ')}
              </span>
            </div>
          ))}
        </Card>
      )}

      {groups.map((g) => (
        <section key={g.platoon ?? 'other'} className="space-y-2">
          {g.platoon && (
            <SectionTitle className="mb-0">
              {g.platoon} <span className="font-normal text-ink-60">{strength(g.bunks.flatMap((b) => b.members))}</span>
            </SectionTitle>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {g.bunks.map((b) => (
              <Card key={b.label} className="p-3">
                <div className="flex items-baseline justify-between mb-1">
                  <span className="text-sm font-semibold text-ink">{b.label}</span>
                  <span className="text-sm text-ink-60">{strength(b.members)}</span>
                </div>
                <ul className="text-sm">
                  {b.members.map(({ soldier: s, reasons, flagged, duty }) => {
                    const keyed = !!flagged || (reasons.length > 0 && reasons[0] !== NO_REASON)
                    return (
                      <li key={s.name}>
                        <label className="flex items-center gap-2 py-0.5">
                          <Checkbox checked={reasons.length === 0} onChange={() => toggle(s, keyed)} />
                          <span className={`truncate ${reasons.length ? 'text-ink-60' : 'text-ink'}`}>{[s.four_d, s.rank, s.name].filter(Boolean).join(' ')}</span>
                          {reasons.length > 0 && <span className="ml-auto shrink-0 text-xs text-ink-60">{reasons.join(', ')}</span>}
                          {flagged && <span className="ml-auto shrink-0 text-xs text-ink-60">⚠️ {flagged.join(', ')}</span>}
                          {duty && !reasons.length && !flagged && <span className="ml-auto shrink-0 text-xs text-ink-60">{duty}</span>}
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </Card>
            ))}
          </div>
        </section>
      ))}

      {groups.length > 0 && <MessageBox title="Strength message" text={generateBunkMessage(settings.overview.message_title, date, paradeTime, groups)} />}
    </div>
  )
}
