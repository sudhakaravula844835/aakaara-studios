import { flattenSubEventsByMonth, isUnconfirmedStage, stageLabel } from './board-utils.js';
import { localDateKey } from './attention.js';
// Part of the same board.js <-> project-modal.js circular-import cycle
// documented in project-modal.js (which imports refreshProjects from
// board.js) and in list-view.js (which imports both openDetailPanel from
// here and refreshProjects from board.js). Safe in this file because
// openDetailPanel is only ever invoked from inside a marker's click/keydown
// handler below, never at module-evaluation time. A future top-level call
// to openDetailPanel in this file would be a real hazard — a TDZ error at
// page load — so watch for that.
import { openDetailPanel } from './project-modal.js';

let currentCalendarMonth = new Date();
let cachedProjects = [];

export function renderCalendarView(projects) {
  cachedProjects = projects;
  const container = document.getElementById('calendarViewContainer');
  container.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'calendar-header';

  const prevBtn = document.createElement('button');
  prevBtn.textContent = '‹';
  prevBtn.setAttribute('aria-label', 'Previous month');
  prevBtn.addEventListener('click', () => {
    currentCalendarMonth = new Date(currentCalendarMonth.getFullYear(), currentCalendarMonth.getMonth() - 1, 1);
    renderCalendarView(cachedProjects);
  });

  const monthLabel = document.createElement('div');
  monthLabel.id = 'calendarMonthYear';
  monthLabel.textContent = currentCalendarMonth.toLocaleString('default', { month: 'long', year: 'numeric' });

  const nextBtn = document.createElement('button');
  nextBtn.textContent = '›';
  nextBtn.setAttribute('aria-label', 'Next month');
  nextBtn.addEventListener('click', () => {
    currentCalendarMonth = new Date(currentCalendarMonth.getFullYear(), currentCalendarMonth.getMonth() + 1, 1);
    renderCalendarView(cachedProjects);
  });

  header.appendChild(prevBtn);
  header.appendChild(monthLabel);
  header.appendChild(nextBtn);
  container.appendChild(header);

  const weekdaysRow = document.createElement('div');
  weekdaysRow.className = 'calendar-grid';
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => {
    const wd = document.createElement('div');
    wd.className = 'calendar-weekday';
    wd.textContent = d;
    weekdaysRow.appendChild(wd);
  });
  container.appendChild(weekdaysRow);

  const daysGrid = document.createElement('div');
  daysGrid.className = 'calendar-grid';

  const year = currentCalendarMonth.getFullYear();
  const month = currentCalendarMonth.getMonth();
  const entries = flattenSubEventsByMonth(projects, year, month);
  const entriesByDay = {};
  entries.forEach(entry => {
    if (!entriesByDay[entry.day]) entriesByDay[entry.day] = [];
    entriesByDay[entry.day].push(entry);
  });

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = localDateKey(new Date());
  const projectsById = new Map(projects.map(p => [p.id, p]));

  for (let i = 0; i < firstDayOfWeek; i++) {
    daysGrid.appendChild(document.createElement('div'));
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day';
    if (localDateKey(new Date(year, month, day)) === todayKey) {
      cell.classList.add('is-today');
      cell.setAttribute('aria-current', 'date');
    }

    const dayNumber = document.createElement('div');
    dayNumber.className = 'calendar-day-number';
    dayNumber.textContent = day;
    cell.appendChild(dayNumber);

    const dayEntries = entriesByDay[day] || [];
    dayEntries.forEach(entry => {
      // Open quotes are outlined, confirmed work is filled; the stage is in
      // the label and tooltip too, so it isn't told by colour alone.
      // (Declined quotes never reach here: flattenSubEventsByMonth drops them.)
      const project = projectsById.get(entry.projectId);
      const isQuote = isUnconfirmedStage(project?.stage);
      const what = `${entry.clientName} — ${entry.subEventName}`;
      const fullText = project ? `${what}, ${stageLabel(project.stage)}` : what;
      const marker = document.createElement('div');
      marker.className = `calendar-marker ${isQuote ? 'calendar-marker-quote' : 'calendar-marker-confirmed'}`;
      marker.setAttribute('role', 'button');
      marker.setAttribute('tabindex', '0');
      marker.setAttribute('aria-label', fullText);
      marker.addEventListener('click', () => {
        if (project) openDetailPanel(project);
      });
      marker.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          marker.click();
        }
      });

      const text = document.createElement('span');
      text.className = 'calendar-marker-text';
      text.textContent = [entry.clientName, entry.subEventName].filter(Boolean).join(' · ');
      marker.appendChild(text);

      const tooltip = document.createElement('div');
      tooltip.className = 'tooltip';
      tooltip.textContent = fullText;
      marker.appendChild(tooltip);

      cell.appendChild(marker);
    });

    daysGrid.appendChild(cell);
  }

  container.appendChild(daysGrid);
}
