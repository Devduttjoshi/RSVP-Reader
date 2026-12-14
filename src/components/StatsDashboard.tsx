import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BookOpen, Check, ChevronRight, Play } from 'lucide-react';
import {
  DEFAULT_CUSTOM_THEME,
  getLocalDateKey,
  type AppTheme,
  type BookRecord,
  type CustomThemeColors,
  type ReaderMode,
  type ReadingSession,
} from '../types/library';
import { BookCoverArt } from './BookCoverArt';
import { ActivityRing } from './ios/ActivityRing';

interface StatsDashboardProps {
  books: BookRecord[];
  sessions: ReadingSession[];
  dailyGoalMinutes: number;
  deviceVaultStats: { bookCount: number; totalBytes: number };
  theme: AppTheme;
  customTheme?: CustomThemeColors;
  onUpdateDailyGoal: (minutes: number) => Promise<void>;
  onResumeBook: (book: BookRecord, mode: ReaderMode) => void;
}

const CHART_PALETTES: Record<
  Exclude<AppTheme, 'custom'>,
  {
    grid: string;
    tick: string;
    tooltipBg: string;
    tooltipBorder: string;
    tooltipText: string;
    barFill: string;
    lineStroke: string;
    dotFill: string;
  }
> = {
  paper: {
    grid: '#E7E2D8',
    tick: '#6B655D',
    tooltipBg: '#FFFFFF',
    tooltipBorder: '#E7E2D8',
    tooltipText: '#1C1917',
    barFill: '#1D4ED8',
    lineStroke: '#1C1917',
    dotFill: '#1D4ED8',
  },
  sepia: {
    grid: '#DFD3B8',
    tick: '#766450',
    tooltipBg: '#FBF6EA',
    tooltipBorder: '#DFD3B8',
    tooltipText: '#3B2F23',
    barFill: '#9A5B13',
    lineStroke: '#3B2F23',
    dotFill: '#9A5B13',
  },
  dark: {
    grid: '#1E293B',
    tick: '#94A3B8',
    tooltipBg: '#0F172A',
    tooltipBorder: '#334155',
    tooltipText: '#F1F5F9',
    barFill: '#3B82F6',
    lineStroke: '#E2E8F0',
    dotFill: '#60A5FA',
  },
  obsidian: {
    grid: '#23232D',
    tick: '#8E8E9E',
    tooltipBg: '#111116',
    tooltipBorder: '#2E2E3B',
    tooltipText: '#ECECF1',
    barFill: '#8B5CF6',
    lineStroke: '#ECECF1',
    dotFill: '#A78BFA',
  },
  forest: {
    grid: '#24352F',
    tick: '#8FA89D',
    tooltipBg: '#14201C',
    tooltipBorder: '#2C423A',
    tooltipText: '#E6EFEA',
    barFill: '#10B981',
    lineStroke: '#E6EFEA',
    dotFill: '#34D399',
  },
};

function buildPastDays(count: number): Array<{ dateKey: string; label: string }> {
  const days: Array<{ dateKey: string; label: string }> = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({
      dateKey: getLocalDateKey(d),
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    });
  }
  return days;
}

export function StatsDashboard({
  books,
  sessions,
  dailyGoalMinutes,
  theme,
  customTheme = DEFAULT_CUSTOM_THEME,
  onUpdateDailyGoal,
  onResumeBook,
}: StatsDashboardProps) {
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(dailyGoalMinutes);

  const palette =
    theme === 'custom'
      ? {
          grid: customTheme.border,
          tick: customTheme.muted,
          tooltipBg: customTheme.surface,
          tooltipBorder: customTheme.border,
          tooltipText: customTheme.text,
          barFill: customTheme.accent,
          lineStroke: customTheme.text,
          dotFill: customTheme.accent,
        }
      : CHART_PALETTES[theme];
  const chartTooltipStyle = {
    backgroundColor: palette.tooltipBg,
    borderColor: palette.tooltipBorder,
    color: palette.tooltipText,
    borderRadius: '8px',
    fontSize: '12px',
  };

  const metrics = useMemo(() => {
    const completedCount = books.filter((b) => b.status === 'completed').length;
    const inProgressCount = books.filter((b) => b.status === 'reading').length;
    const totalWordsRead = sessions.reduce((sum, s) => sum + s.wordsRead, 0);
    const totalSeconds = sessions.reduce((sum, s) => sum + s.durationSeconds, 0);
    const totalMinutes = Math.round(totalSeconds / 60);
    const avgWpm =
      sessions.length > 0
        ? Math.round(sessions.reduce((sum, s) => sum + s.wpm, 0) / sessions.length)
        : 0;
    const peakWpm = sessions.reduce((max, s) => Math.max(max, s.wpm), 0);

    const activeDates = new Set(sessions.map((s) => s.dateKey));
    let streak = 0;
    const cursor = new Date();
    if (!activeDates.has(getLocalDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDates.has(getLocalDateKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    const todayKey = getLocalDateKey();
    const todayMinutes = Math.round(
      sessions
        .filter((s) => s.dateKey === todayKey)
        .reduce((sum, s) => sum + s.durationSeconds, 0) / 60
    );

    return {
      completedCount,
      inProgressCount,
      totalWordsRead,
      totalMinutes,
      avgWpm,
      peakWpm,
      streak,
      todayMinutes,
    };
  }, [books, sessions]);

  const dailyChartData = useMemo(() => {
    const days = buildPastDays(14);
    const map = new Map<string, { words: number; minutes: number }>();
    for (const s of sessions) {
      const prev = map.get(s.dateKey) || { words: 0, minutes: 0 };
      map.set(s.dateKey, {
        words: prev.words + s.wordsRead,
        minutes: prev.minutes + s.durationSeconds / 60,
      });
    }
    return days.map((d) => {
      const entry = map.get(d.dateKey) || { words: 0, minutes: 0 };
      return {
        date: d.label,
        dateKey: d.dateKey,
        words: Math.round(entry.words),
        minutes: Math.round(entry.minutes * 10) / 10,
      };
    });
  }, [sessions]);

  const speedTrendData = useMemo(() => {
    const recent = [...sessions].sort((a, b) => a.createdAt - b.createdAt).slice(-12);
    return recent.map((s, idx) => ({
      session: `#${idx + 1}`,
      wpm: s.wpm,
      book: s.bookTitle,
      mode: s.mode,
    }));
  }, [sessions]);

  const goalPct = Math.min(
    100,
    Math.round((metrics.todayMinutes / Math.max(1, dailyGoalMinutes)) * 100)
  );

  const sortedBooksForTracker = useMemo(() => {
    return [...books].sort((a, b) => {
      if (a.status === 'reading' && b.status !== 'reading') return -1;
      if (b.status === 'reading' && a.status !== 'reading') return 1;
      return b.progressPercent - a.progressPercent;
    });
  }, [books]);

  const handleSaveGoal = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const safe = Math.max(5, Math.min(240, Math.round(goalDraft)));
    await onUpdateDailyGoal(safe);
    setEditingGoal(false);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--app-text)] tracking-tight">
          Statistics
        </h1>
      </div>

      {/* Unified KPI Strip + Apple-Style Activity Ring Daily Goal */}
      <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-[var(--app-border)] p-5 sm:p-6">
          <div className="lg:pr-6">
            <p className="text-xs font-medium text-[var(--app-muted)]">Completed</p>
            <p className="mt-1.5 font-mono tabular-nums text-3xl font-semibold text-[var(--app-text)]">
              {metrics.completedCount}
              <span className="text-base font-normal text-[var(--app-muted)]"> / {books.length}</span>
            </p>
            <p className="mt-1 text-xs text-[var(--app-muted)]">
              {metrics.inProgressCount} reading
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-xs font-medium text-[var(--app-muted)]">Words Read</p>
            <p className="mt-1.5 font-mono tabular-nums text-3xl font-semibold text-[var(--app-text)]">
              {metrics.totalWordsRead.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-[var(--app-muted)] font-mono tabular-nums">
              {metrics.totalMinutes} min total
            </p>
          </div>

          <div className="lg:px-6">
            <p className="text-xs font-medium text-[var(--app-muted)]">Average Speed</p>
            <p className="mt-1.5 font-mono tabular-nums text-3xl font-semibold text-[var(--app-accent)]">
              {metrics.avgWpm || '—'}
              <span className="text-sm font-normal text-[var(--app-muted)] ml-1">WPM</span>
            </p>
            <p className="mt-1 text-xs text-[var(--app-muted)] font-mono tabular-nums">
              Peak {metrics.peakWpm || '—'} WPM
            </p>
          </div>

          <div className="lg:pl-6">
            <p className="text-xs font-medium text-[var(--app-muted)]">Streak</p>
            <p className="mt-1.5 font-mono tabular-nums text-3xl font-semibold text-[var(--app-text)]">
              {metrics.streak}
              <span className="text-sm font-normal text-[var(--app-muted)] ml-1">
                {metrics.streak === 1 ? 'day' : 'days'}
              </span>
            </p>
            <p className="mt-1 text-xs text-[var(--app-muted)] font-mono tabular-nums">
              {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
            </p>
          </div>
        </div>

        {/* Integrated Daily Goal with Apple-Style Activity Ring */}
        <div className="px-5 sm:px-6 py-4 border-t border-[var(--app-border)] bg-[var(--app-bg)]/50 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <ActivityRing percent={goalPct} size={48} strokeWidth={4.5} completed={goalPct >= 100} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--app-text)]">Daily Reading Goal</p>
              <p className="text-xs font-mono tabular-nums text-[var(--app-muted)] mt-0.5">
                {metrics.todayMinutes} / {dailyGoalMinutes} min
              </p>
            </div>
          </div>

          {editingGoal ? (
            <form onSubmit={handleSaveGoal} className="flex items-center gap-2 shrink-0">
              <input
                type="number"
                min={5}
                max={240}
                value={goalDraft}
                onChange={(e) => setGoalDraft(Number(e.target.value))}
                aria-label="Daily goal minutes"
                className="w-16 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
              />
              <span className="text-xs text-[var(--app-muted)]">min</span>
              <button
                type="submit"
                className="ios-press inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3 h-3" />
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setGoalDraft(dailyGoalMinutes);
                setEditingGoal(true);
              }}
              className="ios-press px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--app-accent)] bg-[var(--app-accent-soft)] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edit goal
            </button>
          )}
        </div>
      </section>

      {/* Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-6 min-w-0 overflow-hidden">
          <h2 className="font-serif text-base font-semibold text-[var(--app-text)] mb-4">
            14-Day Volume
          </h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: palette.tick }}
                  tickLine={false}
                  axisLine={{ stroke: palette.grid }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: palette.tick }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip contentStyle={chartTooltipStyle} />
                <Bar dataKey="words" name="Words" fill={palette.barFill} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-6 min-w-0 overflow-hidden">
          <h2 className="font-serif text-base font-semibold text-[var(--app-text)] mb-4">
            Speed Trend (WPM)
          </h2>
          <div className="h-56 w-full">
            {speedTrendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={speedTrendData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
                  <XAxis
                    dataKey="session"
                    tick={{ fontSize: 11, fill: palette.tick }}
                    tickLine={false}
                    axisLine={{ stroke: palette.grid }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: palette.tick }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip contentStyle={chartTooltipStyle} />
                  <Line
                    type="monotone"
                    dataKey="wpm"
                    name="WPM"
                    stroke={palette.lineStroke}
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: palette.dotFill, strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--app-muted)]">
                No sessions yet.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Book Progress — iOS Inset Grouped List on Mobile, Clean Table on Desktop */}
      <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--app-border)]">
          <h2 className="font-serif text-base font-semibold text-[var(--app-text)]">
            Book Progress
          </h2>
        </div>

        {sortedBooksForTracker.length === 0 ? (
          <div className="p-10 text-center text-sm text-[var(--app-muted)]">
            No books yet.
          </div>
        ) : (
          <>
            {/* Mobile iOS Inset Grouped Rows (zero horizontal scrolling) */}
            <div className="md:hidden divide-y divide-[var(--app-border)]">
              {sortedBooksForTracker.map((b) => {
                const pace = Math.max(180, metrics.avgWpm || 300);
                const minsLeft =
                  b.status === 'completed'
                    ? 0
                    : Math.max(1, Math.round((b.totalWords - b.currentWordIndex) / pace));
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onResumeBook(b, 'rsvp')}
                    className="w-full text-left px-4 py-3.5 min-h-[64px] flex items-center gap-3.5 active:bg-[var(--app-surface-2)] transition-colors cursor-pointer"
                  >
                    <div className="w-9 shrink-0 rounded-md overflow-hidden border border-[var(--app-border)]">
                      <BookCoverArt title={b.title} author={b.author} coverUrl={b.coverUrl} compact />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-serif text-sm font-semibold text-[var(--app-text)] truncate">
                        {b.title}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-[var(--app-surface-2)] rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              b.status === 'completed' ? 'bg-emerald-500' : 'bg-[var(--app-accent)]'
                            }`}
                            style={{ width: `${Math.min(100, b.progressPercent)}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[var(--app-muted)] shrink-0">
                          {b.status === 'completed' ? 'Done' : `${b.progressPercent}% · ${minsLeft}m`}
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--app-muted)]/70 shrink-0" />
                  </button>
                );
              })}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--app-border)] text-[11px] font-medium text-[var(--app-muted)] bg-[var(--app-bg)]">
                  <th className="py-2.5 pl-6 pr-4">Book</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Progress</th>
                  <th className="py-2.5 px-4 text-right">Remaining</th>
                  <th className="py-2.5 pl-4 pr-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)] text-sm">
                {sortedBooksForTracker.map((b) => {
                  const pace = Math.max(180, metrics.avgWpm || 300);
                  const minsLeft =
                    b.status === 'completed'
                      ? 0
                      : Math.max(1, Math.round((b.totalWords - b.currentWordIndex) / pace));
                  return (
                    <tr
                      key={b.id}
                      className="hover:bg-[var(--app-surface-2)]/50 transition-colors"
                    >
                      <td className="py-3 pl-6 pr-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-8 shrink-0 rounded overflow-hidden border border-[var(--app-border)]">
                            <BookCoverArt title={b.title} author={b.author} coverUrl={b.coverUrl} compact />
                          </div>
                          <div className="min-w-0">
                            <p className="font-serif font-medium text-[var(--app-text)] truncate">
                              {b.title}
                            </p>
                            <p className="text-xs text-[var(--app-muted)] truncate">{b.author}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium capitalize ${
                            b.status === 'completed'
                              ? 'text-emerald-500'
                              : b.status === 'reading'
                                ? 'text-[var(--app-accent)]'
                                : 'text-[var(--app-muted)]'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 min-w-[180px]">
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-1.5 bg-[var(--app-surface-2)] rounded-full overflow-hidden">
                            <div
                              className={`h-full ${
                                b.status === 'completed'
                                  ? 'bg-emerald-500'
                                  : 'bg-[var(--app-accent)]'
                              }`}
                              style={{ width: `${Math.min(100, b.progressPercent)}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs text-[var(--app-muted)] w-9 text-right shrink-0">
                            {b.progressPercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[var(--app-muted)] whitespace-nowrap">
                        {b.status === 'completed' ? 'Done' : `${minsLeft}m`}
                      </td>
                      <td className="py-3 pl-4 pr-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onResumeBook(b, 'rsvp')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {b.progressPercent > 0 ? (
                            <Play className="w-3.5 h-3.5" />
                          ) : (
                            <BookOpen className="w-3.5 h-3.5" />
                          )}
                          {b.status === 'completed'
                            ? 'Re-read'
                            : b.progressPercent > 0
                              ? 'Resume'
                              : 'Start'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
