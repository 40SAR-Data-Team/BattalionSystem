import { describe, it, expect } from 'vitest'
import { applyExcludeStayIn } from '@/backend/domain/parade/exception-table'
import { NO_REASON, bunkOf, buildBunks, generateBunkMessage } from '@/backend/domain/overview/bunks'
import type { DutyEntry, Exception, Soldier } from '@/shared/types'

const DAY = '2026-10-11'
const S = (id: string, rank: string, name: string, four_d: string | null, bunk: string | null = null): Soldier =>
  ({ id, rank, name, platoon: '1', four_d, bunk })
let nextId = 1
const ex = (soldier_id: string, scope: string, reason: string, counts_as_absence: boolean, type: string | null = null): Exception => ({
  id: nextId++, name: '', scope, reason, start: DAY, end: DAY, counts_as_absence, soldier_id, type, revoked_at: null,
})

const SOLDIERS = [
  S('a', 'PTE', 'KAI YANG', '1101'),
  S('b', 'PTE', 'ASHRAF BIN AFFENDY', '1102'),
  S('c', 'PTE', 'EDMUND CHEW', '1103'),
  S('d', 'PTE', 'JAY LIEW', '1201'),
  S('e', 'PTE', 'KAUSHAL', '1203'),
  S('f', 'CPL', 'JOHN SANTO', null, 'asa + medic bunk'),
  S('g', 'LCP', 'ZENG YI CHUN', null, 'ASA + MEDIC BUNK'),
  S('h', 'CPT', 'OC ONE', null),
  S('j', '3SG', 'SGT IN BUNK', '1104'), // commanders are not counted, even with a bunk
  { ...S('i', 'PTE', 'POSTED OUT', '1104'), on_strength: false },
]
const EXCEPTIONS = [
  ex('a', 'Others', 'Stay Out', true),
  ex('b', 'Off/Leave', 'Annual Leave', true),
  ex('e', 'Others', 'Stay Out', true),
  ex('e', 'Att C', 'MC', true),
  ex('d', 'Status', 'Excuse Boots', false), // a status keeps him in the bunk
  ex('g', 'Att C', 'Cough', true, 'RSO'), // shown by category, not reason
]
const DUTIES: DutyEntry[] = [
  { duty_type: 'COS', date: DAY, name: 'JOHN SANTO / ZENG YI CHUN' }, // COS and Duty Clerk count in the bunk
  { duty_type: 'RG1', date: DAY, name: 'JAY LIEW' },
]

describe('bunkOf', () => {
  it('reads the 4D, and a Bunk on the roll wins', () => {
    expect(bunkOf(S('x', 'PTE', 'X', '1203'))).toBe('PLT 1 BUNK 2')
    expect(bunkOf(S('x', 'PTE', 'X', '1203', 'plt 2 bunk 4'))).toBe('PLT 2 BUNK 4')
    expect(bunkOf(S('x', 'PTE', 'X', null))).toBeNull()
    expect(bunkOf(S('x', 'PTE', 'X', '12'))).toBeNull()
  })
})

describe('buildBunks', () => {
  const groups = buildBunks(SOLDIERS, EXCEPTIONS, DUTIES, DAY, new Set(['c']))

  it('groups by platoon and bunk, standalone bunks last, no-bunk and posted-out left out', () => {
    expect(groups.map((g) => [g.platoon, g.bunks.map((b) => [b.label, b.members.length])])).toEqual([
      ['PLT 1', [['PLT 1 BUNK 1', 3], ['PLT 1 BUNK 2', 2]]],
      [null, [['ASA + MEDIC BUNK', 2]]],
    ])
  })

  it('takes reasons from exceptions and duties, and ❌️ for a hand-marked absence', () => {
    const reasons = Object.fromEntries(groups.flatMap((g) => g.bunks.flatMap((b) => b.members.map((m) => [m.soldier.name, m.reasons]))))
    expect(reasons).toEqual({
      'KAI YANG': ['Others - Stay Out'],
      'ASHRAF BIN AFFENDY': ['Leave'],
      'EDMUND CHEW': ['❌️'],
      'JAY LIEW': ['Guard Duty'],
      KAUSHAL: ['Others - Stay Out', 'MC'],
      'JOHN SANTO': [],
      'ZENG YI CHUN': ['RSO'],
    })
  })
})

describe('in-camp duties', () => {
  it('keeps COS and non-absent Others (Covering Medic) in the bunk, labelled', () => {
    const medics = ['a', 'c', 'f'].map((id) => ex(id, 'Others', 'Covering Medic', false))
    const members = buildBunks(SOLDIERS, medics, DUTIES, DAY, new Set()).flatMap((g) => g.bunks.flatMap((b) => b.members))
    const of = (name: string) => members.find((m) => m.soldier.name === name)!
    expect(of('JOHN SANTO')).toMatchObject({ reasons: [], duty: 'COS, Covering Medic' })
    expect(of('KAI YANG')).toMatchObject({ reasons: [], duty: 'Covering Medic' })
    expect(of('EDMUND CHEW')).toMatchObject({ reasons: [], duty: 'Covering Medic' })
    expect(of('JAY LIEW')).toMatchObject({ reasons: ['Guard Duty'] })
    expect(of('JAY LIEW').duty).toBeUndefined()
  })

  it('labels any exception not counted absent, e.g. a status, and keeps them in', () => {
    const members = buildBunks(SOLDIERS, [ex('b', 'Status', 'Excuse Boots', false)], [], DAY, new Set()).flatMap((g) => g.bunks.flatMap((b) => b.members))
    expect(members.find((m) => m.soldier.name === 'ASHRAF BIN AFFENDY')).toMatchObject({ reasons: [], duty: 'Status - Excuse Boots' })
  })
})

describe('present despite a reason', () => {
  const groups = buildBunks(SOLDIERS, EXCEPTIONS, [], DAY, new Set(), new Set(['a']))

  it('counts the soldier in, flags the reason, and lists them in the message', () => {
    const kai = groups[0].bunks[0].members.find((m) => m.soldier.name === 'KAI YANG')!
    expect(kai).toMatchObject({ reasons: [], flagged: ['Others - Stay Out'] })
    expect(generateBunkMessage('t', DAY, '21:30', groups)).toContain('*⚠️ PRESENT DESPITE REASON*\n> 1101 PTE KAI YANG - Others - Stay Out')
  })
})

describe('generateBunkMessage', () => {
  it('prints each bunk\'s strength and only who is out', () => {
    const groups = buildBunks(SOLDIERS, EXCEPTIONS, [], DAY, new Set())
    expect(generateBunkMessage('Strength CAA', DAY, '21:30', groups)).toBe([
      '*STRENGTH CAA 111026 2130HRS*',
      '',
      '*PLT 1: 2/5*',
      '',
      '*PLT 1 BUNK 1 (1/3)*',
      '> 1101 PTE KAI YANG - Others - Stay Out',
      '> 1102 PTE ASHRAF BIN AFFENDY - Leave',
      '',
      '*PLT 1 BUNK 2 (1/2)*',
      '> 1203 PTE KAUSHAL - Others - Stay Out, MC',
      '',
      '*ASA + MEDIC BUNK (1/2)*',
      '> LCP ZENG YI CHUN - RSO',
    ].join('\n'))
  })
})

describe('excusing stay-in personnel', () => {
  const stayIn: Exception = { ...ex('d', 'Status', 'Excuse Stay-In', false) }
  const out = (exclude: boolean) => buildBunks(SOLDIERS, applyExcludeStayIn([stayIn], exclude), [], DAY, new Set())
    .flatMap((g) => g.bunks.flatMap((b) => b.members)).find((m) => m.soldier.name === 'JAY LIEW')!

  it('keeps a stay-in soldier in the bunk unless excluded', () => {
    expect(out(false).reasons).toEqual([])
    expect(out(true).reasons).toEqual(['Status - Excuse Stay-In'])
  })
})

describe('notes for exceptions not counted absent', () => {
  const at = (soldier_id: string, scope: string, reason: string, start: string, end: string, absent = false): Exception =>
    ({ ...ex(soldier_id, scope, reason, absent), start, end })
  const member = (exs: Exception[], name: string, opts: { duties?: DutyEntry[]; out?: string[] } = {}) =>
    buildBunks(SOLDIERS, exs, opts.duties ?? [], DAY, new Set(opts.out ?? []))
      .flatMap((g) => g.bunks.flatMap((b) => b.members)).find((m) => m.soldier.name === name)!

  it('labels any scope: Others by its bare reason, the rest by category or "Scope - reason"', () => {
    const m = member([
      ex('a', 'Others', 'Covering Medic', false),
      ex('a', 'Status', 'Excuse Boots', false),
      ex('a', 'Report Sick', 'Cough', false, 'RSI'),
    ], 'KAI YANG')
    expect(m).toMatchObject({ reasons: [], duty: 'Covering Medic, Status - Excuse Boots, RSI' })
  })

  it('falls back to "Others" when the reason is blank or whitespace', () => {
    expect(member([ex('a', 'Others', '', false)], 'KAI YANG').duty).toBe('Others')
    expect(member([ex('a', 'Others', '   ', false)], 'KAI YANG').duty).toBe('Others')
  })

  it('trims the Others reason and shows a repeated note once', () => {
    const m = member([ex('a', 'Others', '  Covering Medic ', false), ex('a', 'Others', 'Covering Medic', false)], 'KAI YANG')
    expect(m.duty).toBe('Covering Medic')
  })

  it('shows an absent exception only as a reason, never as a note', () => {
    const m = member([ex('a', 'Others', 'Covering Medic', true)], 'KAI YANG')
    expect(m).toMatchObject({ reasons: ['Others - Covering Medic'] })
    expect(m.duty).toBeUndefined()
  })

  it('splits absent and non-absent exceptions on the same day', () => {
    const m = member([ex('a', 'Att C', 'MC', true), ex('a', 'Others', 'Covering Medic', false)], 'KAI YANG')
    expect(m).toMatchObject({ reasons: ['MC'], duty: 'Covering Medic' })
  })

  it('counts start and end days, and nothing outside them', () => {
    const one = (start: string, end: string) => member([at('a', 'Others', 'Covering Medic', start, end)], 'KAI YANG').duty
    expect(one(DAY, DAY)).toBe('Covering Medic')
    expect(one('2026-10-09', DAY)).toBe('Covering Medic') // ends today
    expect(one(DAY, '2026-10-13')).toBe('Covering Medic') // starts today
    expect(one('2026-10-09', '2026-10-10')).toBeUndefined() // ended yesterday
    expect(one('2026-10-12', '2026-10-13')).toBeUndefined() // starts tomorrow
  })

  it('ignores a revoked exception', () => {
    expect(member([{ ...ex('a', 'Others', 'Covering Medic', false), revoked_at: '2026-10-10T00:00:00Z' }], 'KAI YANG').duty).toBeUndefined()
  })

  it('keeps the note when the soldier is unticked by hand', () => {
    expect(member([ex('a', 'Others', 'Covering Medic', false)], 'KAI YANG', { out: ['a'] }))
      .toMatchObject({ reasons: [NO_REASON], duty: 'Covering Medic' })
  })

  it('keeps the note next to an out-of-camp duty', () => {
    const m = member([ex('d', 'Others', 'Covering Medic', false)], 'JAY LIEW', { duties: DUTIES })
    expect(m).toMatchObject({ reasons: ['Guard Duty'], duty: 'Covering Medic' })
  })

  it('leaves notes out of the strength message and the count', () => {
    const groups = buildBunks(SOLDIERS, [ex('a', 'Others', 'Covering Medic', false)], [], DAY, new Set())
    const msg = generateBunkMessage('STRENGTH', DAY, '21:00', groups)
    expect(msg).not.toContain('Covering Medic')
    expect(msg).toContain('*PLT 1 BUNK 1 (3/3)*')
  })
})
