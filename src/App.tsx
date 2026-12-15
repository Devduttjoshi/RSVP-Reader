import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowUpCircle,
  BookOpen,
  Cloud,
  Search,
  ShieldAlert,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAppCoordinator } from './hooks/useAppCoordinator';
import { useAppUpdates } from './hooks/useAppUpdates';
import { useCongestedView } from './hooks/useCongestedView';
import { useFirebaseAuth } from './hooks/useFirebaseAuth';
import { useLibraryStore } from './hooks/useLibraryStore';
import { IOS_TOAST_SPRING, haptic } from './lib/haptics';
import type { LibrarySortOption } from './types/library';
import { AccountSheet } from './components/AccountSheet';
import { AppUpdateSheet } from './components/AppUpdateSheet';
import { BookCard } from './components/BookCard';
import { BookCoverArt } from './components/BookCoverArt';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { DataBackupModal } from './components/DataBackupModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReaderStudio } from './components/ReaderStudio';
import { ReviewsView } from './components/ReviewsView';
import { SettingsView } from './components/SettingsView';
import { SharedFavoritesView } from './components/SharedFavoritesView';
import { StatsDashboard } from './components/StatsDashboard';
import { UploadEpubModal } from './components/UploadEpubModal';
import { SegmentedControl } from './components/ios/SegmentedControl';
import { TabBar } from './components/ios/TabBar';

type LibraryFilterTab = 'all' | 'reading' | 'completed' | 'unread' | 'favorites';

export default function App() {
  // Firebase Authentication (Google Sign-In for Firestore cloud sync)
  const authState = useFirebaseAuth();
  const [accountOpen, setAccountOpen] = useState(false);

  // MVVM Observable Store (offline-first local cache + live Firestore cloud sync when signed in)
  const store = useLibraryStore({
    user: authState.user,
    authReady: authState.authReady,
  });

  // Server-side Release & Update Policy (local-first mobile launch, immediate critical + DB refresh, 7-day non-critical)
  const updates = useAppUpdates({
    onRefreshDatabase: store.refreshDatabaseForCriticalUpdate,
    onNotify: store.showToast,
  });

  // iOS Coordinator (tab navigation, sheet presentation, reader launch, draft guards)
  const coordinator = useAppCoordinator({
    books: store.books,
    booksRef: store.booksRef,
    resolveBookChapters: store.resolveBookChapters,
    showToast: store.showToast,
  });

  // Dynamically detect congested header view so buttons collapse cleanly to icon-only
  const headerContainerRef = useRef<HTMLDivElement | null>(null);
  const isNarrowMobile = useCongestedView(headerContainerRef, 440);
  const isMediumDesktop = useCongestedView(headerContainerRef, 920);
  const isHeaderDesktop = !useCongestedView(headerContainerRef, 768);
  const isHeaderCongested = isNarrowMobile || (isHeaderDesktop && isMediumDesktop);

  // View-local library filtering & drag-drop state (initialized from app-wide Settings default)
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<LibraryFilterTab>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<LibrarySortOption>(() => store.prefs.defaultLibrarySort);
  const [isLibraryDragging, setIsLibraryDragging] = useState(false);

  // Keep Library sort in sync whenever defaultLibrarySort is updated in Settings
  useEffect(() => {
    setSortBy(store.prefs.defaultLibrarySort);
  }, [store.prefs.defaultLibrarySort]);

  const handleLibraryFileDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsLibraryDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      coordinator.openUpload(file);
    },
    [coordinator]
  );

  // Derived genres & filtered library shelf
  const availableGenres = useMemo(() => {
    const set = new Set(store.books.map((b) => b.genre).filter(Boolean));
    return Array.from(set).sort();
  }, [store.books]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = store.books.filter((b) => {
      if (statusFilter === 'reading' && b.status !== 'reading') return false;
      if (statusFilter === 'completed' && b.status !== 'completed') return false;
      if (statusFilter === 'unread' && b.status !== 'unread') return false;
      if (statusFilter === 'favorites' && !b.isFavorite) return false;
      if (genreFilter !== 'all' && b.genre !== genreFilter) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.genre.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'progress') return b.progressPercent - a.progressPercent;
      if (sortBy === 'rating') return b.rating - a.rating;
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }, [genreFilter, searchQuery, sortBy, statusFilter, store.books]);

  const continueReadingBook = useMemo(() => {
    const inProgress = store.books
      .filter((b) => b.status === 'reading')
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return inProgress[0] ?? store.books[0] ?? null;
  }, [store.books]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== 'all' || genreFilter !== 'all';

  const showContinueHero = Boolean(continueReadingBook) && !hasActiveFilters;

  const statusSegmentOptions = useMemo(
    () =>
      [
        { id: 'all', label: `All (${store.books.length})` },
        { id: 'reading', label: 'Reading' },
        { id: 'completed', label: 'Completed' },
        { id: 'unread', label: 'Unread' },
        { id: 'favorites', label: 'Favorites' },
      ] as const,
    [store.books.length]
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen max-w-full overflow-x-clip bg-[var(--app-bg)] text-[var(--app-text)] flex flex-col transition-colors duration-200">
        {/* Fixed Notch-Safe Frosted iOS Navigation Bar */}
        <header className="fixed top-0 inset-x-0 z-30 ios-glass border-b border-[var(--app-border)] pt-safe px-safe">
          <div
            ref={headerContainerRef}
            className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-3 sm:gap-6 min-w-0"
          >
            {/* Zone 1: Brand Wordmark */}
            <button
              type="button"
              onClick={() => coordinator.navigateTab('library')}
              className="font-serif text-lg sm:text-xl font-bold tracking-tight text-[var(--app-text)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline cursor-pointer"
            >
              RSVP Reader
            </button>

            {/* Zone 2: Desktop Primary Navigation */}
            <nav
              className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium min-w-0"
              aria-label="Primary navigation"
            >
              {(
                [
                  { id: 'library', label: 'Library' },
                  { id: 'statistics', label: 'Stats' },
                  { id: 'reviews', label: 'Reviews' },
                  { id: 'shared', label: 'Favorites' },
                  { id: 'settings', label: 'Settings' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => coordinator.navigateTab(item.id)}
                  className={`relative py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    coordinator.activeTab === item.id
                      ? 'text-[var(--app-text)]'
                      : 'text-[var(--app-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  {item.label}
                  {coordinator.activeTab === item.id && (
                    <motion.span
                      layoutId="desktop-nav-underline"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-[var(--app-accent)]"
                    />
                  )}
                </button>
              ))}
            </nav>

            {/* Zone 3: Server Update Indicator + Cloud Sync + Adaptive Primary Action */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {updates.availableUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    updates.setUpdateSheetOpen(true);
                  }}
                  title={`${updates.availableUpdate.reasonLabel}: v${updates.availableUpdate.manifest.version}`}
                  aria-label={`${updates.availableUpdate.reasonLabel} available: version ${updates.availableUpdate.manifest.version}`}
                  className={`ios-press relative inline-flex items-center justify-center gap-1.5 h-9 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isHeaderCongested ? 'w-9 px-0' : 'px-3'
                  } ${
                    updates.availableUpdate.effectiveSeverity === 'critical'
                      ? 'border-red-500/40 bg-red-500/12 text-red-500 hover:bg-red-500/20'
                      : 'border-[var(--app-accent)]/40 bg-[var(--app-accent-soft)] text-[var(--app-accent)] hover:border-[var(--app-accent)]'
                  }`}
                >
                  {updates.availableUpdate.effectiveSeverity === 'critical' ? (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {!isHeaderCongested && (
                    <span>
                      {updates.availableUpdate.effectiveSeverity === 'critical'
                        ? 'Critical Update'
                        : `v${updates.availableUpdate.manifest.version}`}
                    </span>
                  )}
                  <span
                    className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ${
                      updates.availableUpdate.effectiveSeverity === 'critical'
                        ? 'bg-red-500'
                        : 'bg-[var(--app-accent)]'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setAccountOpen(true);
                }}
                title={authState.user ? `Cloud Sync (${authState.user.email || 'Signed in'})` : 'Cloud Sync'}
                aria-label={authState.user ? 'Open Cloud Sync account' : 'Sign in for Cloud Sync'}
                className="ios-press w-9 h-9 rounded-xl flex items-center justify-center text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-2)] shrink-0 cursor-pointer"
              >
                {authState.user ? (
                  authState.user.photoURL ? (
                    <img
                      src={authState.user.photoURL}
                      alt={authState.user.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover border border-[var(--app-border)]"
                    />
                  ) : (
                    <UserIcon className="w-4 h-4 text-[var(--app-accent)]" />
                  )
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
              </button>

              <PWAInstallButton iconOnly={isHeaderCongested} />

              <button
                type="button"
                onClick={() => coordinator.openUpload(null)}
                title="Import EPUB"
                aria-label="Import EPUB"
                className={`ios-press inline-flex items-center justify-center gap-1.5 h-9 text-xs font-medium text-[var(--app-accent-fg)] bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap shrink-0 cursor-pointer ${
                  isHeaderCongested ? 'w-9 px-0' : 'px-3.5'
                }`}
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                {!isHeaderCongested && <span>Import EPUB</span>}
              </button>
            </div>
          </div>
        </header>

        {/* Spacer matching fixed header height + device safe-area top inset */}
        <div className="pt-safe shrink-0" aria-hidden="true">
          <div className="h-14 md:h-16" />
        </div>

        {/* Main Content Canvas — extra bottom padding on mobile for fixed iOS TabBar */}
        <main
          className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-24 md:py-9"
          onDragOver={(e) => {
            if (coordinator.activeTab !== 'library') return;
            e.preventDefault();
            setIsLibraryDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsLibraryDragging(false);
          }}
          onDrop={coordinator.activeTab === 'library' ? handleLibraryFileDrop : undefined}
        >
          {coordinator.activeTab === 'library' && (
            <div className="space-y-8">
              {store.books.length === 0 ? (
                /* Clean Empty State with Direct Drag-and-Drop */
                <section
                  className={`border-2 border-dashed rounded-2xl p-10 sm:p-16 text-center max-w-xl mx-auto my-8 transition-colors ${
                    isLibraryDragging
                      ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)]'
                  }`}
                >
                  <div className="w-12 h-12 rounded-2xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] flex items-center justify-center mx-auto mb-5">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--app-text)] tracking-tight text-balance">
                    Your library is empty
                  </h1>
                  <p className="text-sm text-[var(--app-muted)] mt-2">
                    Drop a DRM-free <span className="font-mono">.epub</span> here or choose a file.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => coordinator.openUpload(null)}
                      className="ios-press inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Import EPUB
                    </button>
                    <button
                      type="button"
                      onClick={() => coordinator.setBackupOpen(true)}
                      className="ios-press inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] whitespace-nowrap cursor-pointer"
                    >
                      Restore Backup
                    </button>
                  </div>
                </section>
              ) : (
                <>
                  {/* Minimalistic Continue Reading Card — cover, title, and progress only */}
                  {showContinueHero && continueReadingBook && (
                    <section aria-label="Continue reading">
                      <button
                        type="button"
                        onClick={() =>
                          void coordinator.launchReader(
                            continueReadingBook,
                            store.prefs.defaultReaderMode
                          )
                        }
                        className="ios-press group w-full sm:max-w-md bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-[var(--app-accent)]/60 rounded-2xl p-3.5 flex items-center gap-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)] cursor-pointer"
                      >
                        <div className="w-14 sm:w-16 shrink-0 rounded-lg overflow-hidden border border-[var(--app-border)] shadow-sm">
                          <BookCoverArt
                            title={continueReadingBook.title}
                            author={continueReadingBook.author}
                            coverUrl={continueReadingBook.coverUrl}
                            compact
                          />
                        </div>

                        <div className="flex-1 min-w-0 space-y-2.5">
                          <h1 className="font-serif text-base sm:text-lg font-semibold text-[var(--app-text)] group-hover:text-[var(--app-accent)] transition-colors leading-snug line-clamp-2">
                            {continueReadingBook.title}
                          </h1>

                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 h-1.5 bg-[var(--app-surface-2)] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  continueReadingBook.status === 'completed'
                                    ? 'bg-emerald-500'
                                    : 'bg-[var(--app-accent)]'
                                }`}
                                style={{
                                  width: `${Math.min(100, continueReadingBook.progressPercent)}%`,
                                }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-xs text-[var(--app-muted)] shrink-0">
                              {continueReadingBook.progressPercent}%
                            </span>
                          </div>
                        </div>
                      </button>
                    </section>
                  )}

                  {/* Shelf Controls & Book Grid */}
                  <section className="space-y-6">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--app-border)]">
                        {/* iOS Segmented Control */}
                        <SegmentedControl
                          options={statusSegmentOptions}
                          value={statusFilter}
                          onChange={setStatusFilter}
                          layoutId="library-status-segment"
                          ariaLabel="Filter library by status"
                        />

                        {/* Search + Genre + Sort */}
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative flex-1 sm:flex-initial min-w-[200px]">
                            <Search className="w-4 h-4 text-[var(--app-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              ref={coordinator.searchInputRef}
                              type="search"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setSearchQuery('');
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder="Search library… (/)"
                              aria-label="Search library"
                              className="w-full sm:w-56 pl-9 pr-3 py-2 text-sm bg-[var(--app-surface)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                            />
                          </div>

                          {availableGenres.length > 1 && (
                            <select
                              value={genreFilter}
                              onChange={(e) => {
                                haptic.selection();
                                setGenreFilter(e.target.value);
                              }}
                              aria-label="Filter by genre"
                              className="px-3 py-2 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                            >
                              <option value="all">All Genres</option>
                              {availableGenres.map((g) => (
                                <option key={g} value={g}>
                                  {g}
                                </option>
                              ))}
                            </select>
                          )}

                          <select
                            value={sortBy}
                            onChange={(e) => {
                              haptic.selection();
                              setSortBy(e.target.value as LibrarySortOption);
                            }}
                            aria-label="Sort books"
                            className="px-3 py-2 text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                          >
                            <option value="recent">Recent</option>
                            <option value="title">Title A–Z</option>
                            <option value="progress">Progress</option>
                            <option value="rating">Highest Rated</option>
                          </select>
                        </div>
                      </div>

                      {filteredBooks.length === 0 ? (
                        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-10 text-center">
                          <p className="font-serif text-base font-medium text-[var(--app-text)]">
                            No matching books
                          </p>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                setSearchQuery('');
                                setStatusFilter('all');
                                setGenreFilter('all');
                              }}
                              className="ios-press mt-4 px-4 py-2 text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--app-surface-2)] rounded-xl cursor-pointer"
                            >
                              Reset Filters
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-5 sm:gap-x-6 gap-y-8">
                          {filteredBooks.map((book) => (
                            <BookCard
                              key={book.id}
                              book={book}
                              defaultWpm={store.prefs.defaultWpm}
                              defaultReaderMode={store.prefs.defaultReaderMode}
                              onOpenDetail={(b) => coordinator.openBookDetail(b.id)}
                              onQuickRead={(b, mode) => void coordinator.launchReader(b, mode)}
                              onToggleFavorite={(b) => void store.toggleFavorite(b)}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                </>
              )}
            </div>
          )}

          {coordinator.activeTab === 'statistics' && (
            <StatsDashboard
              books={store.books}
              sessions={store.sessions}
              dailyGoalMinutes={store.prefs.dailyGoalMinutes}
              deviceVaultStats={store.deviceVaultStats}
              theme={store.prefs.theme}
              customTheme={store.prefs.customTheme}
              onUpdateDailyGoal={store.updateDailyGoal}
              onResumeBook={(b, mode) => void coordinator.launchReader(b, mode)}
            />
          )}

          {coordinator.activeTab === 'reviews' && (
            <ReviewsView
              books={store.books}
              reviews={store.reviews}
              onDirtyChange={coordinator.setReviewsDirty}
              onSaveReview={store.saveReview}
              onDeleteReview={store.deleteReview}
              onOpenBook={(b) => coordinator.openBookDetail(b.id)}
            />
          )}

          {coordinator.activeTab === 'shared' && (
            <SharedFavoritesView
              books={store.books}
              sharedFavorites={store.sharedFavorites}
              onDirtyChange={coordinator.setSharedDirty}
              onShareFavorite={store.shareFavorite}
              onDeleteSharedFavorite={store.deleteSharedFavorite}
              onLaunchReader={(b, mode) => void coordinator.launchReader(b, mode)}
              onOpenBook={(b) => coordinator.openBookDetail(b.id)}
            />
          )}

          {coordinator.activeTab === 'settings' && (
            <SettingsView
              prefs={store.prefs}
              deviceVaultStats={store.deviceVaultStats}
              counts={{
                books: store.books.length,
                sessions: store.sessions.length,
                reviews: store.reviews.length,
                shared: store.sharedFavorites.length,
              }}
              user={authState.user}
              signingIn={authState.signingIn}
              syncingLocal={store.syncingLocal}
              authError={authState.authError}
              unsyncedLocalCount={store.unsyncedLocalCount}
              onUpdateTheme={store.updateTheme}
              onUpdateCustomTheme={store.updateCustomTheme}
              onUpdateDefaultWpm={store.updateWpmPreference}
              onUpdateDynamicWpm={store.updateDynamicWpm}
              onUpdateSmartPauses={store.updateSmartPauses}
              onUpdateDefaultReaderMode={store.updateDefaultReaderMode}
              onUpdateDefaultFontSize={store.updateDefaultFontSizeLevel}
              onUpdateDefaultFontFamily={store.updateDefaultFontFamily}
              customFont={store.customFont}
              onUploadCustomFont={store.uploadCustomFont}
              onClearCustomFont={store.clearCustomFont}
              onUpdateDailyGoal={store.updateDailyGoal}
              onUpdateDefaultLibrarySort={store.updateDefaultLibrarySort}
              onUpdateAutoSync={store.updateAutoSync}
              onResetDefaults={store.resetDefaultPrefs}
              onSignIn={authState.signInWithGoogle}
              onSignOut={authState.signOutUser}
              onSyncLocalToCloud={() => store.syncLocalDataToCloud()}
              onOpenBackupModal={() => coordinator.setBackupOpen(true)}
              onExportJsonBackup={store.exportJsonBackup}
              currentRelease={updates.currentRelease}
              availableUpdate={updates.availableUpdate}
              checkingUpdate={updates.checking}
              lastCheckedAt={updates.releaseState.lastCheckedAt}
              onCheckForUpdates={() => updates.checkForUpdates({ manual: true })}
              onOpenUpdateSheet={() => updates.setUpdateSheetOpen(true)}
            />
          )}
        </main>

        {/* Native-Style Mobile iOS TabBar */}
        <TabBar activeTab={coordinator.activeTab} onSelect={coordinator.navigateTab} />

        {/* Adaptive iOS Presentation Sheets */}
        <UploadEpubModal
          isOpen={coordinator.uploadOpen}
          initialFile={coordinator.droppedEpubFile}
          defaultWpm={store.prefs.defaultWpm}
          defaultFontSizeLevel={store.prefs.defaultFontSizeLevel}
          defaultFontFamily={store.prefs.defaultFontFamily}
          customFontVersion={store.customFontVersion}
          onClose={coordinator.closeUpload}
          onDirtyChange={coordinator.setUploadDirty}
          onConfirmImport={async (params) => {
            const added = await store.importEpub(params);
            coordinator.openBookDetail(added.id);
          }}
        />

        <DataBackupModal
          isOpen={coordinator.backupOpen}
          onClose={() => coordinator.setBackupOpen(false)}
          stats={{
            books: store.books.length,
            sessions: store.sessions.length,
            reviews: store.reviews.length,
            shared: store.sharedFavorites.length,
          }}
          onExportJson={store.exportJsonBackup}
          onImportJson={store.importJsonBackup}
        />

        <AccountSheet
          isOpen={accountOpen}
          onClose={() => setAccountOpen(false)}
          user={authState.user}
          signingIn={authState.signingIn}
          syncingLocal={store.syncingLocal}
          authError={authState.authError}
          bookCount={store.books.length}
          unsyncedLocalCount={store.unsyncedLocalCount}
          autoSync={store.prefs.autoSync}
          onToggleAutoSync={store.updateAutoSync}
          onSignIn={authState.signInWithGoogle}
          onSignOut={authState.signOutUser}
          onSyncLocalToCloud={() => store.syncLocalDataToCloud()}
        />

        <AppUpdateSheet
          isOpen={updates.updateSheetOpen}
          onClose={() => updates.setUpdateSheetOpen(false)}
          currentRelease={updates.currentRelease}
          availableUpdate={updates.availableUpdate}
          applyStage={updates.applyStage}
          applyError={updates.applyError}
          isCriticalBlocking={updates.isCriticalBlocking}
          onApplyUpdate={() => updates.applyUpdate()}
          onDeferUpdate={updates.deferNonCriticalUpdate}
        />

        <BookDetailDrawer
          book={coordinator.selectedBook}
          chapters={coordinator.drawerChapters}
          loadingChapters={coordinator.loadingDrawerChapters}
          reviews={store.reviews}
          defaultWpm={store.prefs.defaultWpm}
          defaultFontSizeLevel={store.prefs.defaultFontSizeLevel}
          defaultFontFamily={store.prefs.defaultFontFamily}
          customFont={store.customFont}
          customFontVersion={store.customFontVersion}
          onClose={coordinator.closeBookDetail}
          onDirtyChange={coordinator.setDrawerDirty}
          onLaunchReader={(b, mode, chIdx) => void coordinator.launchReader(b, mode, chIdx)}
          onUpdateStatus={store.updateBookStatus}
          onUpdateRating={async (b, rating) => {
            haptic.selection();
            await store.updateBookSocial(b, { rating });
          }}
          onToggleFavorite={store.toggleFavorite}
          onSaveReview={store.saveReview}
          onDeleteReview={store.deleteReview}
          onShareFavorite={store.shareFavorite}
          onDownloadLocalEpub={store.downloadLocalEpub}
          onReindexChapters={async (b) => {
            const refreshed = await store.reindexBookChapters(b);
            if (refreshed) {
              coordinator.setDrawerChapters(refreshed);
            }
          }}
          onDeleteBook={async (b) => {
            await store.deleteBook(b);
            coordinator.closeBookDetail();
          }}
        />

        {coordinator.readerLaunch && (
          <ReaderStudio
            book={coordinator.readerLaunch.book}
            chapters={coordinator.readerLaunch.chapters}
            initialMode={coordinator.readerLaunch.mode}
            initialChapterIndex={coordinator.readerLaunch.chapterIndex}
            defaultWpm={store.prefs.defaultWpm}
            defaultDynamicWpm={store.prefs.dynamicWpm}
            defaultSmartPauses={store.prefs.smartPauses}
            defaultFontSizeLevel={store.prefs.defaultFontSizeLevel}
            defaultFontFamily={store.prefs.defaultFontFamily}
            customFont={store.customFont}
            customFontVersion={store.customFontVersion}
            theme={store.prefs.theme}
            customTheme={store.prefs.customTheme}
            onThemeChange={store.updateTheme}
            onWpmChange={store.updateWpmPreference}
            onDynamicWpmChange={store.updateDynamicWpm}
            onSmartPausesChange={store.updateSmartPauses}
            onFontSizeLevelChange={store.updateDefaultFontSizeLevel}
            onFontFamilyChange={store.updateDefaultFontFamily}
            onUploadCustomFont={store.uploadCustomFont}
            onClearCustomFont={store.clearCustomFont}
            onSaveProgress={store.saveProgress}
            onLogSession={store.logSession}
            onClose={coordinator.closeReader}
          />
        )}

        {/* Spring-Animated Floating Toast (clears iOS TabBar on mobile) */}
        <AnimatePresence>
          {store.toast && (
            <motion.div
              key="ios-toast"
              role="status"
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={IOS_TOAST_SPRING}
              className="fixed bottom-20 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-[90] flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl ios-glass border border-[var(--app-border)] text-[var(--app-text)] shadow-xl text-xs font-medium sm:max-w-sm"
            >
              <span className="truncate">{store.toast}</span>
              <button
                type="button"
                onClick={store.dismissToast}
                aria-label="Dismiss notification"
                className="p-1 text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
