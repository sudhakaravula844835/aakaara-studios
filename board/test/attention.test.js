import { describe, it, expect } from 'vitest';
import {
  POST_PRODUCTION_STAGES, localDateKey, daysBetween, relativeDayLabel,
  upcomingShoots, confirmedWithoutDeposit, stageEntryTimes, stalledInStage, daysInStage, daysInStageLabel,
  deliveryDue, compareDueDates, balanceDue, isClosedStage, sortProjects, SORT_OPTIONS,
  cardMoney, balanceLeft, openQuotesTotal, owedProjects, COUNTER_GROUPS, STAGE_GROUPS,
} from '../attention.js';
import { PROJECT_STAGES } from '../board-utils.js';

// Offline: these rules are plain functions over the rows fetchProjects()
// returns, so nothing here touches Supabase.

function project(overrides = {}) {
  return {
    id: overrides.id || 'p1',
    client_name: 'Asha & Ravi',
    stage: 'booked',
    deposit_amount: null,
    created_at: '2026-01-01T00:00:00+00:00',
    sub_events: [],
    ...overrides,
  };
}

describe('dates', () => {
  it('builds a local YYYY-MM-DD key', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('counts whole days across a daylight-saving change', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-12-16', '2026-12-16')).toBe(0);
    expect(daysBetween('2026-12-16', '2026-12-10')).toBe(-6);
  });

  it('words how far away a shoot is', () => {
    expect(relativeDayLabel(0)).toBe('Today');
    expect(relativeDayLabel(1)).toBe('Tomorrow');
    expect(relativeDayLabel(9)).toBe('In 9 days');
  });
});

describe('upcomingShoots', () => {
  const today = '2026-12-16';

  it('lists each event from today through 14 days out, soonest first', () => {
    const rows = upcomingShoots([
      project({ id: 'a', client_name: 'B couple', sub_events: [
        { name: 'Wedding', event_date: '2026-12-30' },
        { name: 'Haldi', event_date: '2026-12-16' },
      ] }),
      project({ id: 'b', client_name: 'A couple', sub_events: [{ name: 'Sangeet', event_date: '2026-12-30' }] }),
    ], today);
    expect(rows.map(r => [r.project.client_name, r.subEvent.name, r.daysAway])).toEqual([
      ['B couple', 'Haldi', 0],
      ['A couple', 'Sangeet', 14],
      ['B couple', 'Wedding', 14],
    ]);
  });

  it('leaves out past, undated and out-of-window events', () => {
    const rows = upcomingShoots([project({ sub_events: [
      { name: 'Past', event_date: '2026-12-15' },
      { name: 'Undated', event_date: null },
      { name: 'Too far', event_date: '2026-12-31' },
    ] })], today);
    expect(rows).toEqual([]);
  });

  it('only counts confirmed projects, not quotes, declined or completed ones', () => {
    const event = [{ name: 'Wedding', event_date: '2026-12-20' }];
    const rows = upcomingShoots(['quote_sent', 'declined', 'completed', 'booked', 'shoot_completed']
      .map(stage => project({ id: stage, stage, sub_events: event })), today);
    expect(rows.map(r => r.project.stage)).toEqual(['booked', 'shoot_completed']);
  });
});

describe('confirmedWithoutDeposit', () => {
  it('lists Confirmed projects with no deposit or a $0 deposit, by event date, undated last', () => {
    const rows = confirmedWithoutDeposit([
      project({ id: 'undated', deposit_amount: null }),
      project({ id: 'zero', deposit_amount: 0, sub_events: [{ name: 'Wedding', event_date: '2027-03-01' }] }),
      project({ id: 'soon', deposit_amount: null, sub_events: [{ name: 'Wedding', event_date: '2027-01-10' }] }),
      project({ id: 'paid', deposit_amount: 500, sub_events: [{ name: 'Wedding', event_date: '2027-01-01' }] }),
      project({ id: 'later-stage', stage: 'video_editing', deposit_amount: null }),
      project({ id: 'quote', stage: 'quote_sent', deposit_amount: null }),
    ]);
    expect(rows.map(r => [r.project.id, r.date])).toEqual([
      ['soon', '2027-01-10'],
      ['zero', '2027-03-01'],
      ['undated', null],
    ]);
  });
});

describe('stageEntryTimes', () => {
  it('uses the latest change into the current stage, else the creation time', () => {
    const projects = [
      project({ id: 'moved', stage: 'video_editing' }),
      project({ id: 'never-moved', stage: 'shoot_completed', created_at: '2026-10-01T09:00:00+00:00' }),
    ];
    const entries = stageEntryTimes(projects, [
      { project_id: 'moved', new_value: 'video_editing', created_at: '2026-09-01T00:00:00+00:00' },
      { project_id: 'moved', new_value: 'final_delivery', created_at: '2026-10-01T00:00:00+00:00' },
      { project_id: 'moved', new_value: 'video_editing', created_at: '2026-11-01T00:00:00+00:00' },
    ]);
    expect(entries.get('moved')).toBe('2026-11-01T00:00:00+00:00');
    expect(entries.get('never-moved')).toBe('2026-10-01T09:00:00+00:00');
  });
});

describe('stalledInStage', () => {
  const now = new Date('2026-12-16T12:00:00Z');

  it('lists post-production projects over 30 days in their stage, longest first', () => {
    const projects = [
      project({ id: 'p31', stage: 'video_editing' }),
      project({ id: 'p30', stage: 'raw_delivered' }),
      project({ id: 'p90', stage: 'photo_selection' }),
      project({ id: 'booked', stage: 'booked' }),
      project({ id: 'done', stage: 'completed' }),
    ];
    const entries = new Map([
      ['p31', '2026-11-15T11:00:00Z'],
      ['p30', '2026-11-16T12:00:00Z'],
      ['p90', '2026-09-17T12:00:00Z'],
      ['booked', '2026-01-01T00:00:00Z'],
      ['done', '2026-01-01T00:00:00Z'],
    ]);
    expect(stalledInStage(projects, entries, now).map(r => [r.project.id, r.days])).toEqual([
      ['p90', 90],
      ['p31', 31],
    ]);
  });

  it('covers every stage from Shoot completed to Final delivery', () => {
    expect(POST_PRODUCTION_STAGES).toEqual([
      'shoot_completed', 'raw_delivered', 'photo_selection', 'song_finalization', 'video_editing', 'final_delivery',
    ]);
  });

  it('skips a project whose entry time is unknown', () => {
    expect(stalledInStage([project({ stage: 'video_editing' })], new Map(), now)).toEqual([]);
  });
});

describe('daysInStage (Kanban cards, Dashboard stalled list)', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const entries = new Map([
    ['p12', '2026-12-04T09:00:00Z'],
    ['p1', '2026-12-15T11:00:00Z'],
    ['p0', '2026-12-16T08:00:00Z'],
    ['future', '2026-12-17T08:00:00Z'],
    ['bad', 'not a date'],
  ]);
  const days = id => daysInStage(project({ id }), entries, now);

  it('counts whole days since the project entered its stage', () => {
    expect(days('p12')).toBe(12);
    expect(days('p1')).toBe(1);
    expect(days('p0')).toBe(0);
  });

  it('is null when the entry time is unknown or unreadable, and never negative', () => {
    expect(days('missing')).toBeNull();
    expect(days('bad')).toBeNull();
    expect(daysInStage(project(), null, now)).toBeNull();
    expect(days('future')).toBe(0);
  });

  it('says "1 day in stage", otherwise "N days in stage"', () => {
    expect(daysInStageLabel(1)).toBe('1 day in stage');
    expect(daysInStageLabel(0)).toBe('0 days in stage');
    expect(daysInStageLabel(45)).toBe('45 days in stage');
  });
});

describe('deliveryDue', () => {
  const today = '2026-12-16';
  const due = (stage, expected_delivery_date) => deliveryDue(project({ stage, expected_delivery_date }), today);

  it('is late once the date has passed and the project is not Completed', () => {
    expect(due('video_editing', '2026-12-15')).toMatchObject({ state: 'late', date: '2026-12-15', daysAway: -1 });
    expect(due('final_delivery', '2026-11-01').state).toBe('late');
  });

  it('is due soon from today through 7 days out, then just scheduled', () => {
    expect(due('video_editing', '2026-12-16').state).toBe('soon');
    expect(due('video_editing', '2026-12-23').state).toBe('soon');
    expect(due('video_editing', '2026-12-24').state).toBe('scheduled');
  });

  it('asks for a date on confirmed work that has none', () => {
    expect(due('booked', null).state).toBe('unset');
    expect(due('photo_selection', '').state).toBe('unset');
  });

  it('shows a Completed project\'s date without judging it, and nothing for quotes', () => {
    expect(due('completed', '2026-11-01')).toMatchObject({ state: 'delivered', date: '2026-11-01' });
    expect(due('completed', null).state).toBe('none');
    expect(due('quote_sent', '2026-11-01').state).toBe('none');
    expect(due('declined', null).state).toBe('none');
  });
});

describe('compareDueDates', () => {
  it('sorts by delivery due date, projects without one last', () => {
    const sorted = [
      project({ id: 'none', expected_delivery_date: null }),
      project({ id: 'late', expected_delivery_date: '2027-02-01' }),
      project({ id: 'early', expected_delivery_date: '2027-01-01' }),
    ].sort(compareDueDates);
    expect(sorted.map(p => p.id)).toEqual(['early', 'late', 'none']);
  });
});

describe('balanceDue', () => {
  it('is the agreed price minus the deposit on confirmed, unpaid work', () => {
    expect(balanceDue(project({ stage: 'video_editing', confirmed_price: 6000, deposit_amount: 1500 }))).toBe(4500);
    expect(balanceDue(project({ stage: 'booked', confirmed_price: 6000, deposit_amount: null }))).toBe(6000);
  });

  it('is zero once paid, for quotes, without an agreed price, or when the deposit covers it', () => {
    expect(balanceDue(project({ stage: 'completed', confirmed_price: 6000, balance_paid: true }))).toBe(0);
    expect(balanceDue(project({ stage: 'quote_sent', confirmed_price: 6000 }))).toBe(0);
    expect(balanceDue(project({ stage: 'declined', confirmed_price: 6000 }))).toBe(0);
    expect(balanceDue(project({ stage: 'booked', confirmed_price: null }))).toBe(0);
    expect(balanceDue(project({ stage: 'booked', confirmed_price: 1000, deposit_amount: 1200 }))).toBe(0);
  });
});

describe('cardMoney', () => {
  it('shows only the quoted price on quotes, open or declined', () => {
    expect(cardMoney(project({ stage: 'quote_sent', quoted_price: 5200, confirmed_price: null })))
      .toEqual([{ label: 'Quoted', amount: 5200 }]);
    expect(cardMoney(project({ stage: 'declined', quoted_price: null })))
      .toEqual([{ label: 'Quoted', amount: null }]);
  });

  it('shows agreed price, deposit and balance left on confirmed work', () => {
    expect(cardMoney(project({ stage: 'video_editing', quoted_price: 7000, confirmed_price: 6000, deposit_amount: 1500 })))
      .toEqual([
        { label: 'Agreed', amount: 6000 },
        { label: 'Deposit', amount: 1500 },
        { label: 'Balance left', amount: 4500 },
      ]);
  });

  it('keeps a zero deposit as $0 but leaves a missing one blank', () => {
    expect(cardMoney(project({ confirmed_price: 6000, deposit_amount: 0 }))[1]).toEqual({ label: 'Deposit', amount: 0 });
    expect(cardMoney(project({ confirmed_price: 6000, deposit_amount: null }))[1]).toEqual({ label: 'Deposit', amount: null });
  });

  it('marks the balance paid once Balance Paid is ticked', () => {
    expect(cardMoney(project({ stage: 'completed', confirmed_price: 6000, deposit_amount: 1500, balance_paid: true }))[2])
      .toEqual({ label: 'Balance left', amount: null, paid: true });
  });

  it('leaves the balance blank when no agreed price is set', () => {
    expect(cardMoney(project({ confirmed_price: null, deposit_amount: 500 }))).toEqual([
      { label: 'Agreed', amount: null },
      { label: 'Deposit', amount: 500 },
      { label: 'Balance left', amount: null },
    ]);
  });

  it('reads amounts sent as text', () => {
    expect(cardMoney(project({ confirmed_price: '6000', deposit_amount: '1000' }))[2]).toEqual({ label: 'Balance left', amount: 5000 });
  });
});

describe('balanceLeft', () => {
  it('is nothing for quotes, open or declined', () => {
    expect(balanceLeft(project({ stage: 'quote_sent', confirmed_price: 6000 }))).toBeNull();
    expect(balanceLeft(project({ stage: 'declined', confirmed_price: 6000 }))).toBeNull();
  });

  it('is the amount still owed, paid, or unknown without an agreed price', () => {
    expect(balanceLeft(project({ confirmed_price: 6000, deposit_amount: 1500 }))).toEqual({ amount: 4500 });
    expect(balanceLeft(project({ stage: 'completed', confirmed_price: 6000, balance_paid: true }))).toEqual({ amount: null, paid: true });
    expect(balanceLeft(project({ confirmed_price: null }))).toEqual({ amount: null });
  });
});

describe('openQuotesTotal', () => {
  it('adds up quoted prices on open quotes only', () => {
    const projects = [
      project({ id: 'q1', stage: 'quote_sent', quoted_price: 5000 }),
      project({ id: 'q2', stage: 'quote_sent', quoted_price: '2500' }),
      project({ id: 'q3', stage: 'quote_sent', quoted_price: null }),
      project({ id: 'd', stage: 'declined', quoted_price: 9000 }),
      project({ id: 'b', stage: 'booked', quoted_price: 8000 }),
      project({ id: 'c', stage: 'completed', quoted_price: 4000 }),
    ];
    expect(openQuotesTotal(projects)).toBe(7500);
    expect(openQuotesTotal([])).toBe(0);
  });
});

describe('owedProjects', () => {
  it('lists confirmed work that still owes money, largest balance first', () => {
    const projects = [
      project({ id: 'small', client_name: 'B', confirmed_price: 3000, deposit_amount: 2000 }),
      project({ id: 'paid', confirmed_price: 9000, balance_paid: true }),
      project({ id: 'quote', stage: 'quote_sent', confirmed_price: 9000 }),
      project({ id: 'covered', confirmed_price: 1000, deposit_amount: 1000 }),
      project({ id: 'big', stage: 'completed', confirmed_price: 8000, deposit_amount: 1000 }),
      project({ id: 'tieA', client_name: 'A', confirmed_price: 1000 }),
    ];
    expect(owedProjects(projects).map(p => p.id)).toEqual(['big', 'tieA', 'small']);
  });
});

describe('isClosedStage', () => {
  it('treats Completed and Declined as closed', () => {
    expect(['completed', 'declined', 'booked', 'quote_sent'].map(isClosedStage)).toEqual([true, true, false, false]);
  });
});

describe('sortProjects', () => {
  const today = '2026-12-16';
  const ev = date => [{ name: 'Wedding', event_date: date }];
  const projects = [
    project({ id: 'quote-soon', stage: 'quote_sent', sub_events: ev('2026-12-20') }),
    project({ id: 'done', stage: 'completed', sub_events: ev('2026-06-01') }),
    project({ id: 'editing-no-due', stage: 'video_editing', sub_events: ev('2026-10-01') }),
    project({ id: 'booked-later', stage: 'booked', sub_events: ev('2027-03-01') }),
    project({ id: 'declined', stage: 'declined', sub_events: ev('2027-01-01') }),
    project({ id: 'editing-late', stage: 'final_delivery', expected_delivery_date: '2026-12-01', sub_events: ev('2026-09-01') }),
    project({ id: 'booked-soon', stage: 'booked', sub_events: [
      { name: 'Haldi', event_date: '2026-12-10' }, { name: 'Wedding', event_date: '2026-12-18' },
    ] }),
    project({ id: 'editing-due', stage: 'photo_selection', expected_delivery_date: '2027-01-10', sub_events: ev('2026-11-01') }),
    project({ id: 'booked-past', stage: 'booked', sub_events: ev('2026-12-01') }),
  ];
  const ids = sortKey => sortProjects(projects, sortKey, today).map(p => p.id);

  it('offers What\'s next, Event date, Stage and Balance due, in that order', () => {
    expect(SORT_OPTIONS.map(o => o.key)).toEqual(['next', 'event', 'stage', 'balance']);
  });

  it('What\'s next: confirmed by next upcoming shoot, then post-production by due date, then quotes, then closed', () => {
    expect(ids('next')).toEqual([
      'booked-soon', 'booked-later', 'booked-past',
      'editing-late', 'editing-due', 'editing-no-due',
      'quote-soon',
      'done', 'declined',
    ]);
  });

  it('Event date: earliest event first', () => {
    expect(ids('event').slice(0, 3)).toEqual(['done', 'editing-late', 'editing-no-due']);
  });

  it('Stage: workflow order, Declined last', () => {
    const stages = sortProjects(projects, 'stage', today).map(p => p.stage);
    expect(stages[0]).toBe('quote_sent');
    expect(stages.at(-2)).toBe('completed');
    expect(stages.at(-1)).toBe('declined');
  });

  it('Balance due: largest first', () => {
    const owed = [
      project({ id: 'small', stage: 'booked', confirmed_price: 3000, deposit_amount: 2000 }),
      project({ id: 'paid', stage: 'video_editing', confirmed_price: 9000, balance_paid: true }),
      project({ id: 'big', stage: 'video_editing', confirmed_price: 9000, deposit_amount: 1000 }),
    ];
    expect(sortProjects(owed, 'balance', today).map(p => p.id)).toEqual(['big', 'small', 'paid']);
  });

  it('does not reorder the array it is given', () => {
    const copy = [...projects];
    sortProjects(projects, 'next', today);
    expect(projects).toEqual(copy);
  });
});

describe('COUNTER_GROUPS (the header counters)', () => {
  const countedBy = stage => COUNTER_GROUPS.filter(group => group.has({ stage })).map(group => group.label);

  it('counts each stage in the agreed counters', () => {
    expect(countedBy('quote_sent')).toEqual(['Quotes sent']);
    expect(countedBy('booked')).toEqual(['Active weddings']);
    expect(countedBy('shoot_completed')).toEqual(['Active weddings']);
    for (const stage of ['raw_delivered', 'photo_selection', 'song_finalization']) {
      expect(countedBy(stage), stage).toEqual(['Active weddings', 'Waiting on client']);
    }
    expect(countedBy('video_editing')).toEqual(['Active weddings', 'Editing']);
    expect(countedBy('final_delivery')).toEqual(['Active weddings', 'Final delivery']);
    expect(countedBy('completed')).toEqual([]);
    expect(countedBy('declined')).toEqual([]);
  });

  it('keys a one-stage counter by its stage, and a several-stage one by a key no stage has', () => {
    const stageKeys = PROJECT_STAGES.map(stage => stage.key);
    expect(Object.keys(STAGE_GROUPS).sort()).toEqual(['group:active', 'group:waiting']);
    for (const { key } of COUNTER_GROUPS) {
      expect(stageKeys.includes(key), key).toBe(!(key in STAGE_GROUPS));
    }
  });
});
