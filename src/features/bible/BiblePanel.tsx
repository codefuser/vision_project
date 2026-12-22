import { useEffect, useMemo, useRef, useState, memo, useCallback, useDeferredValue } from "react";
import { useDebounce } from "@/hooks/useDebounce";
import { useShallow } from "zustand/react/shallow";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Check,
  Hash,
  Languages,
  ListMusic,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBibleStore, type DisplayMode } from "@/lib/bible/store";
import {
  getBible,
  ensureChapterLoaded,
  subscribeBibleProgress,
  type BibleLang,
} from "@/lib/bible/loader";
import { parseReference, getChapterVerses, type VerseHit } from "@/lib/bible/search";
import { useBibleSearchWorker } from "@/lib/bible/use-bible-search-worker";
import {
  ensureWordIndex,
  getBibleSuggestions,
  type BibleSuggestion,
} from "@/lib/bible/suggestions";
import { getCrossReferences } from "@/lib/bible/cross-refs";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { projectVerse } from "@/projection/adapters/bible.adapter";
import { projectVerseAt } from "@/lib/bible/project-ref";
import { Input } from "@/components/ui/input";
import { useShortcut } from "@/lib/shortcuts/use-shortcut";
import { useProjection } from "@/stores/projection.store";
import { useBibleRecent } from "@/stores/bible-recent.store";
import { useBibleSearchQueue, type QueuedVerse } from "@/stores/bible-search-queue.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { useBibleVersions } from "@/stores/bible-versions.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { splitLongVerse } from "@/lib/bible/split-verse";
import { useWorkspace } from "@/features/workspace/workspace.store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { BibleSuggestionsDropdown } from "./BibleSuggestionsDropdown";
import { BookRangeFilter } from "./BookRangeFilter";
import { BibleQueueView } from "./BibleQueueView";
import { BibleVersionsDialog } from "./BibleVersionsDialog";
import { useVoiceSearch } from "./useVoiceSearch";

type SearchMode = "reference" | "verse";
type FilterChip = "all" | "ot" | "nt" | "favorites" | "recent" | "queue";

interface DisplayHit {
  hit: VerseHit;
  pair?: VerseHit;
}

function favKey(book: number, chapter: number, verse: number) {
  return `${book}:${chapter}:${verse}`;
}

function matchesExactVerseRef(projected: string | null, ref: string): boolean {
  if (!projected || !ref) return false;
  if (projected === ref) return true;
  let idx = projected.indexOf(ref);
  while (idx !== -1) {
    const prev = idx > 0 ? projected[idx - 1] : "";
    const next = projected[idx + ref.length] ?? "";
    const prevOk = !prev || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(prev);
    const nextOk = !next || !/\d/.test(next);
    if (prevOk && nextOk) return true;
    idx = projected.indexOf(ref, idx + 1);
  }
  return false;
}

export function BiblePanel() {
  const {
    lang,
    displayMode,
    query,
    loading,
    loaded,
    error,
    favorites,
    setLang,
    setDisplayMode,
    setQuery,
    ensureLoaded,
    ensureBoth,
    addFavorite,
    removeFavorite,
  } = useBibleStore(
    useShallow((s) => ({
      lang: s.lang,
      displayMode: s.displayMode,
      query: s.query,
      loading: s.loading,
      loaded: s.loaded,
      error: s.error,
      favorites: s.favorites,
      setLang: s.setLang,
      setDisplayMode: s.setDisplayMode,
      setQuery: s.setQuery,
      ensureLoaded: s.ensureLoaded,
      ensureBoth: s.ensureBoth,
      addFavorite: s.addFavorite,
      removeFavorite: s.removeFavorite,
    })),
  );

  const wsBibleSearch = useWorkspace((s) => s.bibleSearch);
  const wsScrollPos = useWorkspace((s) => s.scrollPositions.bible);
  const setBibleSearch = useWorkspace((s) => s.setBibleSearch);
  const setScrollPosition = useWorkspace((s) => s.setScrollPosition);
  const pendingSearchFocus = useWorkspace((s) => s.pendingSearchFocus);
  const setPendingSearchFocus = useWorkspace((s) => s.setPendingSearchFocus);

  const searchHistory = useBibleSearchQueue((s) => s.searchHistory);
  const addHistory = useBibleSearchQueue((s) => s.addHistory);
  const removeHistory = useBibleSearchQueue((s) => s.removeHistory);
  const clearHistory = useBibleSearchQueue((s) => s.clearHistory);
  const queue = useBibleSearchQueue((s) => s.queue);
  const addToQueue = useBibleSearchQueue((s) => s.addToQueue);
  const addRunSheetItem = useRunSheet((s) => s.addItem);
  const removeFromQueue = useBibleSearchQueue((s) => s.removeFromQueue);
  const moveQueueItem = useBibleSearchQueue((s) => s.moveQueueItem);
  const clearQueue = useBibleSearchQueue((s) => s.clearQueue);

  const recent = useBibleRecent((s) => s.items);
  const pushRecent = useBibleRecent((s) => s.push);

  const inputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const debouncedQuery = useDebounce(query, 130);
  const [results, setResults] = useState<DisplayHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedRange, setSelectedRange] = useState<number[]>([]);
  const [searchMeta, setSearchMeta] = useState<{
    total: number;
    otCount: number;
    ntCount: number;
    ms: number;
    autoFallback: boolean;
  } | null>(null);
  const [chapterCtx, setChapterCtx] = useState<{ book: number; chapter: number } | null>(null);
  const [dataRev, setDataRev] = useState(0);
  const [cols, setCols] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const w = window.innerWidth;
      return w >= 1200 ? 3 : w >= 700 ? 2 : 1;
    }
    return 2;
  });

  // Filter states (tucked neatly inside Filters popover so header stays ultra-clean)
  const [filterChip, setFilterChip] = useState<FilterChip>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [verseJumpOpen, setVerseJumpOpen] = useState(false);
  const [showBookRange, setShowBookRange] = useState(false);
  const [fromBook, setFromBook] = useState<number | undefined>(undefined);
  const [toBook, setToBook] = useState<number | undefined>(undefined);
  const filtersRef = useRef<HTMLDivElement>(null);
  const verseJumpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filtersOpen && !verseJumpOpen) return;
    const onOut = (e: MouseEvent) => {
      if (filtersOpen && filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
      if (verseJumpOpen && verseJumpRef.current && !verseJumpRef.current.contains(e.target as Node)) {
        setVerseJumpOpen(false);
      }
    };
    document.addEventListener("mousedown", onOut);
    return () => document.removeEventListener("mousedown", onOut);
  }, [filtersOpen, verseJumpOpen]);

  // Suggestions popover states
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [sugHighlightIdx, setSugHighlightIdx] = useState(-1);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [customBibleData, setCustomBibleData] = useState<import("@/lib/bible/loader").BibleData | null>(null);
  const [splitState, setSplitState] = useState<{
    parts: string[];
    pairParts: string[];
    partIdx: number;
    base: DisplayHit;
  } | null>(null);

  const autoSplitLongVerses = useLiveExtras((s) => s.autoSplitLongVerses);
  const activeCustomId = useBibleVersions((s) => s.activeCustomId);
  const customVersions = useBibleVersions((s) => s.versions);
  const loadVersionData = useBibleVersions((s) => s.loadVersionData);
  const activeCustomMeta = useMemo(
    () => customVersions.find((v) => v.id === activeCustomId) ?? null,
    [customVersions, activeCustomId],
  );

  useEffect(() => {
    let cancelled = false;
    if (!activeCustomId) {
      setCustomBibleData(null);
      return;
    }
    void loadVersionData(activeCustomId).then((data) => {
      if (!cancelled) setCustomBibleData(data);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCustomId, loadVersionData]);

  const searchMode = (wsBibleSearch.searchMode as SearchMode) || "reference";
  const setSearchMode = (sm: SearchMode) => setBibleSearch({ searchMode: sm });
  const projectedRef = useProjection((s) => s.state?.textOverlay?.reference ?? null);
  const selectedKeyRef = useRef<string | null>(null);
  const lastQueryRef = useRef<string>("");
  const searchRunIdRef = useRef(0);

  // Loaded Bible references (memoized by dataRev; overlays imported custom version when active)
  const enData = useMemo(() => {
    if (activeCustomMeta?.lang === "en" && customBibleData) return customBibleData;
    return getBible("en") ?? null;
  }, [loaded.en, dataRev, activeCustomMeta, customBibleData]);
  const taData = useMemo(() => {
    if (activeCustomMeta?.lang === "ta" && customBibleData) return customBibleData;
    return getBible("ta") ?? null;
  }, [loaded.ta, dataRev, activeCustomMeta, customBibleData]);
  const { executeSearch } = useBibleSearchWorker(enData, taData);

  // Always load both EN + TA so Tanglish / cross-language search + suggestions work seamlessly
  useEffect(() => {
    void ensureBoth();
  }, [ensureBoth]);

  // Pre-build frequency-sorted Bible word index in idle time for 0ms autocomplete
  useEffect(() => {
    if (enData || taData) {
      ensureWordIndex(enData, taData);
    }
  }, [enData, taData]);

  // Handle Alt+2 / workspace:focus-search
  useEffect(() => {
    const focusInput = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        setShowSuggestions(true);
      });
      setPendingSearchFocus(null);
    };
    if (pendingSearchFocus === "bible") {
      focusInput();
    }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === "bible") focusInput();
    };
    window.addEventListener("workspace:focus-search", handler);
    return () => window.removeEventListener("workspace:focus-search", handler);
  }, [pendingSearchFocus, setPendingSearchFocus]);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    if (!showSuggestions) return;
    const onOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [showSuggestions]);

  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleListScroll = useCallback(() => {
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      const el = listRef.current;
      if (el) setScrollPosition("bible", el.scrollTop);
    }, 180);
  }, [setScrollPosition]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (wsBibleSearch.query) setQuery(wsBibleSearch.query);
  }, []);
  useEffect(() => {
    if (wsScrollPos > 0 && listRef.current) {
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = wsScrollPos;
      });
    }
  }, []);

  // Track container width for responsive columns
  useEffect(() => {
    if (!listRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const width = entry.contentRect.width;
        const nextCols = width >= 720 ? 3 : width >= 460 ? 2 : 1;
        setCols((prev) => (prev !== nextCols ? nextCols : prev));
      }
    });
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, []);

  // Subscribe to background Bible streaming progress
  useEffect(() => {
    return subscribeBibleProgress(() => setDataRev((r) => r + 1));
  }, []);

  const deferredQuery = useDeferredValue(query);
  // Live instant autocomplete suggestions (Tanglish + Books + Frequency Words)
  const suggestions = useMemo<BibleSuggestion[]>(() => {
    if (!deferredQuery.trim()) return [];
    return getBibleSuggestions(deferredQuery, enData, taData, 14);
  }, [deferredQuery, enData, taData]);

  // Voice-to-Verse search (Web Speech API)
  const handleVoiceTranscript = useCallback(
    (text: string) => {
      setQuery(text);
      setBibleSearch({ query: text });
      addHistory(text);
      setShowSuggestions(false);
      setFilterChip("all");
    },
    [setQuery, setBibleSearch, addHistory],
  );
  const voice = useVoiceSearch({
    lang: displayMode === "ta" ? "ta" : "en",
    onTranscript: handleVoiceTranscript,
  });

  // Ensure display mode datasets are loaded when switching
  useEffect(() => {
    if (displayMode === "both") void ensureBoth();
    else void ensureLoaded(displayMode);
  }, [displayMode, ensureBoth, ensureLoaded]);

  // Main search execution effect (Reference -> auto-fallback to Worker Full-Text Search)
  useEffect(() => {
    const primary: BibleLang = displayMode === "ta" ? "ta" : "en";
    const other: BibleLang | null =
      displayMode === "both" ? (primary === "en" ? "ta" : "en") : null;
    const dataPrimary = primary === "ta" ? taData : enData;
    const dataOther = other ? (other === "ta" ? taData : enData) : null;
    if (!dataPrimary) return;

    const buildPair = (h: VerseHit): VerseHit | undefined => {
      if (!dataOther || !other) return undefined;
      const t = dataOther[h.book]?.[h.chapter - 1]?.[h.verse - 1];
      if (!t) return undefined;
      const meta = BIBLE_BOOKS[h.book];
      return {
        book: h.book,
        bookName: meta.name,
        bookNameLocal: other === "ta" ? meta.nameTa : meta.name,
        chapter: h.chapter,
        verse: h.verse,
        text: t,
        score: 0,
      };
    };

    if (filterChip === "queue") {
      return;
    }

    const q = debouncedQuery.trim();
    const queryChanged = q !== lastQueryRef.current;
    lastQueryRef.current = q;

    const testamentOpt = filterChip === "ot" ? "OT" : filterChip === "nt" ? "NT" : undefined;

    // Empty query → Recent / Favorites / Featured verses
    if (!q || filterChip === "favorites" || filterChip === "recent") {
      const out: DisplayHit[] = [];
      if (filterChip === "favorites") {
        for (const f of favorites) {
          const meta = BIBLE_BOOKS[f.book];
          if (!meta) continue;
          const t = dataPrimary[f.book]?.[f.chapter - 1]?.[f.verse - 1] ?? f.text;
          const hit: VerseHit = {
            book: f.book,
            bookName: meta.name,
            bookNameLocal: primary === "ta" ? meta.nameTa : meta.name,
            chapter: f.chapter,
            verse: f.verse,
            text: t,
            score: 0,
          };
          out.push({ hit, pair: buildPair(hit) });
        }
      } else {
        for (const r of recent) {
          const meta = BIBLE_BOOKS[r.book];
          if (!meta) continue;
          const t = dataPrimary[r.book]?.[r.chapter - 1]?.[r.verse - 1];
          if (!t) continue;
          const hit: VerseHit = {
            book: r.book,
            bookName: meta.name,
            bookNameLocal: primary === "ta" ? meta.nameTa : meta.name,
            chapter: r.chapter,
            verse: r.verse,
            text: t,
            score: 0,
          };
          out.push({ hit, pair: buildPair(hit) });
        }
        if (out.length === 0 && filterChip !== "recent") {
          const fHits = [
            { b: 42, c: 3, v: 16 },
            { b: 18, c: 23, v: 1 },
            { b: 0, c: 1, v: 1 },
          ];
          for (const f of fHits) {
            const t = dataPrimary[f.b]?.[f.c - 1]?.[f.v - 1];
            if (!t) continue;
            const meta = BIBLE_BOOKS[f.b];
            const hit: VerseHit = {
              book: f.b,
              bookName: meta.name,
              bookNameLocal: primary === "ta" ? meta.nameTa : meta.name,
              chapter: f.c,
              verse: f.v,
              text: t,
              score: 0,
            };
            out.push({ hit, pair: buildPair(hit) });
          }
        }
      }
      if (filterChip !== "favorites" && filterChip !== "recent") {
        setResults(out);
        setSearchMeta(null);
        setChapterCtx(null);
        if (queryChanged) {
          setActiveIdx(0);
          setSelectedRange([]);
          selectedKeyRef.current = null;
        }
        return;
      }
      if (!q) {
        setResults(out);
        setSearchMeta(null);
        setChapterCtx(null);
        return;
      }
    }

    // Try Reference match first (unless explicitly in "verse" mode)
    const ref = searchMode === "reference" ? parseReference(q) : null;
    if (ref) {
      const start = performance.now();
      let refHits: VerseHit[];
      if (ref.chapter != null && ref.verse == null) {
        refHits = getChapterVerses(ref.book.index, ref.chapter, dataPrimary, primary);
        setChapterCtx({ book: ref.book.index, chapter: ref.chapter });
      } else {
        const ch = dataPrimary[ref.book.index]?.[(ref.chapter ?? 1) - 1];
        refHits = [];
        if (ch) {
          const chNum = ref.chapter ?? 1;
          const vStart = ref.verse ?? 1;
          const vEnd = ref.verseEnd ?? (ref.verse ?? ch.length);
          for (let v = vStart; v <= vEnd; v++) {
            const text = ch[v - 1];
            if (text) {
              refHits.push({
                book: ref.book.index,
                bookName: ref.book.name,
                bookNameLocal: primary === "ta" ? ref.book.nameTa : ref.book.name,
                chapter: chNum,
                verse: v,
                text,
                score: 200,
              });
            }
          }
        }
        setChapterCtx(ref.chapter != null ? { book: ref.book.index, chapter: ref.chapter } : null);
      }
      if (refHits.length === 0) {
        const targetCh = ref.chapter ?? 1;
        void ensureChapterLoaded(primary, ref.book.index, targetCh);
        if (other) void ensureChapterLoaded(other, ref.book.index, targetCh);
      }
      const list: DisplayHit[] = refHits.map((h) => ({ hit: h, pair: buildPair(h) }));
      setResults(list);
      setSearchMeta({
        total: list.length,
        otCount: ref.book.testament === "OT" ? list.length : 0,
        ntCount: ref.book.testament === "NT" ? list.length : 0,
        ms: performance.now() - start,
        autoFallback: false,
      });
      if (queryChanged) {
        setActiveIdx(0);
        setSelectedRange([]);
        selectedKeyRef.current = list[0]
          ? favKey(list[0].hit.book, list[0].hit.chapter, list[0].hit.verse)
          : null;
      }
      return;
    }

    // Full-text cross-language search via Web Worker (auto-fallback from Reference mode too!)
    const runId = ++searchRunIdRef.current;
    setChapterCtx(null);

    void executeSearch(q, primary, 200, {
      testament: testamentOpt,
      fromBook,
      toBook,
    }).then((res) => {
      if (runId !== searchRunIdRef.current) return;
      const list: DisplayHit[] = res.hits.map((h) => ({ hit: h, pair: buildPair(h) }));
      setResults(list);
      setSearchMeta({
        total: res.totalMatches,
        otCount: res.otCount,
        ntCount: res.ntCount,
        ms: res.searchMs,
        autoFallback: searchMode === "reference",
      });
      if (queryChanged) {
        setActiveIdx(0);
        setSelectedRange([]);
        selectedKeyRef.current = list[0]
          ? favKey(list[0].hit.book, list[0].hit.chapter, list[0].hit.verse)
          : null;
      } else if (selectedKeyRef.current) {
        const idx = list.findIndex(
          (d) => favKey(d.hit.book, d.hit.chapter, d.hit.verse) === selectedKeyRef.current,
        );
        if (idx >= 0) setActiveIdx(idx);
      }
    });
  }, [
    debouncedQuery,
    enData,
    taData,
    displayMode,
    lang,
    searchMode,
    filterChip,
    fromBook,
    toBook,
    recent,
    favorites,
    dataRev,
    executeSearch,
  ]);

  // ───────── projection ─────────
  const project = (dh: DisplayHit, partOverride?: number) => {
    const h = dh.hit;
    const pair = dh.pair;
    const primaryLabel =
      displayMode === "ta" || (displayMode === "both" && lang === "ta")
        ? activeCustomMeta?.lang === "ta"
          ? activeCustomMeta.name
          : "தமிழ்"
        : activeCustomMeta?.lang === "en"
          ? activeCustomMeta.name
          : "KJV";
    const metaPrimary = BIBLE_BOOKS[h.book];
    const parts = autoSplitLongVerses ? splitLongVerse(h.text, 220) : [h.text];
    const pairParts =
      autoSplitLongVerses && pair?.text ? splitLongVerse(pair.text, 220) : pair?.text ? [pair.text] : [];
    const activePart = Math.max(0, Math.min(parts.length - 1, partOverride ?? 0));
    const displayText = parts[activePart] ?? h.text;
    const displayPair = pair ? (pairParts[activePart] ?? pairParts[0] ?? pair.text) : undefined;
    const partSuffix = parts.length > 1 ? ` (${activePart + 1}/${parts.length})` : "";
    if (parts.length > 1) {
      setSplitState({ parts, pairParts, partIdx: activePart, base: dh });
    } else {
      setSplitState(null);
    }

    const refPrimary = `${h.bookNameLocal} ${h.chapter}:${h.verse}${partSuffix}`;
    const refSecondary = pair ? `${pair.bookNameLocal} ${pair.chapter}:${pair.verse}${partSuffix}` : null;
    const reference =
      displayMode === "both" && refSecondary ? `${refPrimary} / ${refSecondary}` : refPrimary;
    const refEn = `${metaPrimary.name} ${h.chapter}:${h.verse}${partSuffix}`;
    const refTa = `${metaPrimary.nameTa} ${h.chapter}:${h.verse}${partSuffix}`;
    const primary: BibleLang = displayMode === "ta" ? "ta" : "en";
    const enTxt =
      primary === "en" ? displayText : (displayPair ?? enData?.[h.book]?.[h.chapter - 1]?.[h.verse - 1] ?? "");
    const taTxt =
      primary === "ta" ? displayText : (displayPair ?? taData?.[h.book]?.[h.chapter - 1]?.[h.verse - 1] ?? "");
    projectVerse({
      reference,
      text: displayText,
      translation: primaryLabel,
      subtext: displayPair,
      subtranslation: pair ? (primaryLabel === "KJV" ? "தமிழ்" : "KJV") : undefined,
      referenceEn: refEn,
      referenceTa: refTa,
      textEn: enTxt,
      textTa: taTxt,
      mode: displayMode === "both" ? "both" : primary === "ta" ? "ta" : "en",
      book: h.book,
      chapter: h.chapter,
      verse: h.verse,
    });

    // Sync Next Slide Preview to Stage Monitor (/stage)
    if (parts.length > 1 && activePart + 1 < parts.length) {
      useLiveExtras.getState().setNextSlidePreview({
        label: `${metaPrimary.name} ${h.chapter}:${h.verse} (${activePart + 2}/${parts.length})`,
        text: parts[activePart + 1],
      });
    } else {
      const curIdx = results.findIndex(
        (d) => d.hit.book === h.book && d.hit.chapter === h.chapter && d.hit.verse === h.verse,
      );
      const nextDh = curIdx >= 0 ? results[curIdx + 1] : undefined;
      useLiveExtras.getState().setNextSlidePreview(
        nextDh
          ? {
              label: `${nextDh.hit.bookNameLocal} ${nextDh.hit.chapter}:${nextDh.hit.verse}`,
              text: nextDh.hit.text,
            }
          : null,
      );
    }

    selectedKeyRef.current = favKey(h.book, h.chapter, h.verse);
    pushRecent({
      book: h.book,
      chapter: h.chapter,
      verse: h.verse,
      ref: `${metaPrimary.name} ${h.chapter}:${h.verse}`,
      text: h.text,
    });
    toast.success(`Projecting ${metaPrimary.name} ${h.chapter}:${h.verse}${partSuffix}`);
  };

  const projectCombinedSelected = () => {
    const indices = [...selectedRange].sort((a, b) => a - b);
    if (indices.length < 2) return;
    const items = indices.map((i) => results[i]).filter(Boolean);
    if (items.length === 0) return;
    const first = items[0].hit;
    const last = items[items.length - 1].hit;
    const meta = BIBLE_BOOKS[first.book];
    const sameBookCh = items.every(
      (it) => it.hit.book === first.book && it.hit.chapter === first.chapter,
    );
    const refEn = sameBookCh
      ? `${meta.name} ${first.chapter}:${first.verse}-${last.verse}`
      : `${meta.name} ${first.chapter}:${first.verse} (+${items.length - 1})`;
    const refTa = sameBookCh
      ? `${meta.nameTa} ${first.chapter}:${first.verse}-${last.verse}`
      : `${meta.nameTa} ${first.chapter}:${first.verse} (+${items.length - 1})`;
    const primary: BibleLang = displayMode === "ta" ? "ta" : "en";
    const combinedPrimary = items.map((it) => `${it.hit.verse}. ${it.hit.text}`).join(" ");
    const combinedPair =
      displayMode === "both"
        ? items.map((it) => (it.pair ? `${it.pair.verse}. ${it.pair.text}` : "")).filter(Boolean).join(" ")
        : undefined;
    const reference =
      displayMode === "both" ? `${primary === "ta" ? refTa : refEn} / ${primary === "ta" ? refEn : refTa}` : primary === "ta" ? refTa : refEn;

    projectVerse({
      reference,
      text: combinedPrimary,
      translation: primary === "ta" ? "தமிழ்" : "KJV",
      subtext: combinedPair,
      subtranslation: combinedPair ? (primary === "ta" ? "KJV" : "தமிழ்") : undefined,
      referenceEn: refEn,
      referenceTa: refTa,
      textEn: primary === "en" ? combinedPrimary : (combinedPair ?? ""),
      textTa: primary === "ta" ? combinedPrimary : (combinedPair ?? ""),
      mode: displayMode === "both" ? "both" : primary,
      book: first.book,
      chapter: first.chapter,
      verse: first.verse,
    });
    toast.success(`Projecting ${refEn} (${items.length} verses)`);
  };

  const projectQueuedVerse = (item: QueuedVerse) => {
    const primary: BibleLang = displayMode === "ta" ? "ta" : "en";
    const text = primary === "ta" ? item.textTa || item.textEn : item.textEn || item.textTa;
    const subtext = displayMode === "both" ? item.textTa : undefined;
    const reference =
      displayMode === "both" ? `${item.refEn} / ${item.refTa}` : primary === "ta" ? item.refTa : item.refEn;
    projectVerse({
      reference,
      text,
      translation: primary === "ta" ? "தமிழ்" : "KJV",
      subtext,
      subtranslation: subtext ? "தமிழ்" : undefined,
      referenceEn: item.refEn,
      referenceTa: item.refTa,
      textEn: item.textEn,
      textTa: item.textTa,
      mode: displayMode === "both" ? "both" : primary,
      book: item.book,
      chapter: item.chapter,
      verse: item.verse,
    });
    toast.success(`Projecting ${item.refEn}`);
  };

  const projectAt = (i: number) => {
    const dh = results[i];
    if (dh) project(dh);
  };

  const selectIdx = (i: number, extendRange = false) => {
    if (extendRange) {
      setSelectedRange((prev) => {
        const start = prev.length > 0 ? prev[0] : activeIdx;
        const lo = Math.min(start, i);
        const hi = Math.max(start, i);
        const range: number[] = [];
        for (let k = lo; k <= hi; k++) range.push(k);
        return range;
      });
    } else {
      setSelectedRange([]);
    }
    setActiveIdx(i);
    const dh = results[i];
    if (dh) selectedKeyRef.current = favKey(dh.hit.book, dh.hit.chapter, dh.hit.verse);
  };

  // Suggestion selection handler
  const handleSelectSuggestion = (value: string, kind: "history" | BibleSuggestion["kind"]) => {
    setQuery(value);
    setBibleSearch({ query: value });
    if (kind === "book") {
      setSearchMode("reference");
    } else if (kind === "tanglish" || kind === "word") {
      setSearchMode("verse");
    }
    addHistory(value);
    setShowSuggestions(false);
    setSugHighlightIdx(-1);
    setFilterChip("all");
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const listLen = query.trim() ? suggestions.length : searchHistory.length;
    if (showSuggestions && listLen > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setSugHighlightIdx((prev) => (prev < listLen - 1 ? prev + 1 : 0));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setSugHighlightIdx((prev) => (prev > 0 ? prev - 1 : -1));
        return;
      }
      if (e.key === "Enter" && sugHighlightIdx >= 0) {
        e.preventDefault();
        e.stopPropagation();
        if (!query.trim()) {
          handleSelectSuggestion(searchHistory[sugHighlightIdx], "history");
        } else {
          const s = suggestions[sugHighlightIdx];
          if (s) handleSelectSuggestion(s.value, s.kind);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setShowSuggestions(false);
        setSugHighlightIdx(-1);
        return;
      }
    }
    if (e.key === "Enter" && query.trim()) {
      addHistory(query.trim());
      setShowSuggestions(false);
    }
  };

  // ───────── chapter navigation ─────────
  const navigateChapter = (delta: number) => {
    const ctx = chapterCtx;
    if (!ctx) return;
    const meta = BIBLE_BOOKS[ctx.book];
    if (!meta) return;
    const next = Math.max(1, Math.min(meta.chapters, ctx.chapter + delta));
    if (next === ctx.chapter) return;
    const nextQuery = `${meta.name} ${next}`;
    setQuery(nextQuery);
    setBibleSearch({ query: nextQuery });
    setSearchMode("reference");
  };

  const navigateVerse = (delta: number) => {
    const projected = useProjection.getState().state?.textOverlay;
    if (projected?.kind === "bible_verse") {
      const cur = results[activeIdx]?.hit;
      let book = cur?.book,
        chapter = cur?.chapter,
        verse = cur?.verse;
      if (book == null || chapter == null || verse == null) {
        if (chapterCtx) {
          book = chapterCtx.book;
          chapter = chapterCtx.chapter;
          verse = 1;
        }
      }
      if (book != null && chapter != null && verse != null) {
        const meta = BIBLE_BOOKS[book];
        const chData = getBible(displayMode === "ta" ? "ta" : "en")?.[book]?.[chapter - 1];
        if (meta && chData) {
          let nv = verse + delta;
          let nc = chapter;
          if (nv < 1) {
            if (nc > 1) {
              nc--;
              const prevCh = getBible(displayMode === "ta" ? "ta" : "en")?.[book]?.[nc - 1];
              nv = prevCh ? prevCh.length : 1;
            } else return;
          } else if (nv > chData.length) {
            if (nc < meta.chapters) {
              nc++;
              nv = 1;
            } else return;
          }
          void projectVerseAt({ book, chapter: nc, verse: nv });
          if (nc === chapterCtx?.chapter) {
            const idx = results.findIndex(
              (d) => d.hit.book === book && d.hit.chapter === nc && d.hit.verse === nv,
            );
            if (idx >= 0) selectIdx(idx);
          }
          return;
        }
      }
    }
    navigateChapter(delta);
  };

  // ───────── keyboard shortcuts ─────────
  useShortcut({
    id: "bible.focus-search",
    label: "Focus Bible search",
    category: "bible",
    keys: ["/"],
    scope: "bible",
    handler: () => {
      inputRef.current?.focus();
      setShowSuggestions(true);
    },
  });
  useShortcut({
    id: "bible.next-verse",
    label: "Next verse in list",
    category: "bible",
    keys: ["ArrowDown"],
    scope: "bible",
    allowInInput: true,
    priority: 20,
    handler: () => {
      if (showSuggestions) return false;
      selectIdx(Math.min(activeIdx + 1, Math.max(0, results.length - 1)));
    },
  });
  useShortcut({
    id: "bible.prev-verse",
    label: "Previous verse in list",
    category: "bible",
    keys: ["ArrowUp"],
    scope: "bible",
    allowInInput: true,
    priority: 20,
    handler: () => {
      if (showSuggestions) return false;
      selectIdx(Math.max(0, activeIdx - 1));
    },
  });
  useShortcut({
    id: "bible.extend-down",
    label: "Select next verse (multi-select)",
    category: "bible",
    keys: ["Shift+ArrowDown"],
    scope: "bible",
    priority: 25,
    handler: () => selectIdx(Math.min(activeIdx + 1, Math.max(0, results.length - 1)), true),
  });
  useShortcut({
    id: "bible.next",
    label: "Next (chapter / verse)",
    category: "bible",
    keys: ["ArrowRight"],
    scope: "bible",
    allowInInput: true,
    priority: 20,
    handler: () => navigateVerse(+1),
  });
  useShortcut({
    id: "bible.prev",
    label: "Previous (chapter / verse)",
    category: "bible",
    keys: ["ArrowLeft"],
    scope: "bible",
    allowInInput: true,
    priority: 20,
    handler: () => navigateVerse(-1),
  });
  useShortcut({
    id: "bible.project-selected",
    label: "Project selected verse",
    category: "bible",
    keys: ["Enter"],
    scope: "bible",
    allowInInput: true,
    priority: 20,
    handler: () => {
      if (showSuggestions && sugHighlightIdx >= 0) return false;
      if (selectedRange.length >= 2) {
        projectCombinedSelected();
      } else if (results.length > 0) {
        projectAt(activeIdx);
      }
    },
  });
  useShortcut({
    id: "bible.reproject",
    label: "Re-project current verse",
    category: "bible",
    keys: ["Space"],
    scope: "bible",
    allowInInput: false,
    priority: 20,
    handler: () => projectAt(activeIdx),
  });
  useShortcut({
    id: "bible.lang.tamil",
    label: "Switch to Tamil",
    category: "bible",
    keys: ["Alt+T"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      void setDisplayMode("ta");
      void setLang("ta");
    },
  });
  useShortcut({
    id: "bible.lang.english",
    label: "Switch to English",
    category: "bible",
    keys: ["Alt+E"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      void setDisplayMode("en");
      void setLang("en");
    },
  });
  useShortcut({
    id: "bible.lang.bilingual",
    label: "Switch to Bilingual",
    category: "bible",
    keys: ["Alt+B"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      void setDisplayMode("both");
    },
  });
  useShortcut({
    id: "bible.mode.reference",
    label: "Reference search mode",
    category: "bible",
    keys: ["Alt+R"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      setSearchMode("reference");
      inputRef.current?.focus();
    },
  });
  useShortcut({
    id: "bible.mode.verse",
    label: "Verse content search mode",
    category: "bible",
    description: "Switch to full-text verse search mode",
    keys: ["Alt+F"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      setSearchMode("verse");
      inputRef.current?.focus();
    },
  });
  useShortcut({
    id: "bible.favorite",
    label: "Favorite / Unfavorite verse",
    category: "bible",
    description: "Toggle favorite on the currently highlighted verse",
    keys: ["F"],
    scope: "bible",
    allowInInput: false,
    priority: 15,
    handler: () => {
      const dh = results[activeIdx];
      if (!dh) return;
      const h = dh.hit;
      const key = `${h.book}:${h.chapter}:${h.verse}`;
      const fav = favorites.find((fv) => `${fv.book}:${fv.chapter}:${fv.verse}` === key);
      if (fav) removeFavorite(fav.id);
      else
        addFavorite({
          lang,
          displayMode,
          book: h.book,
          chapter: h.chapter,
          verse: h.verse,
          ref: `${h.bookName} ${h.chapter}:${h.verse}`,
          text: h.text,
        });
    },
  });
  useShortcut({
    id: "bible.copy",
    label: "Copy verse text",
    category: "bible",
    description: "Copy the highlighted verse text to clipboard",
    keys: ["Ctrl+Shift+C"],
    scope: "bible",
    allowInInput: true,
    priority: 15,
    handler: () => {
      const dh = results[activeIdx];
      if (!dh) return;
      const h = dh.hit;
      const ref = `${h.bookName} ${h.chapter}:${h.verse}`;
      const text = `${ref} — ${h.text}`;
      void navigator.clipboard.writeText(text);
      toast.success(`Copied: ${ref}`);
    },
  });

  const fav = useMemo(
    () => new Set(favorites.map((f) => favKey(f.book, f.chapter, f.verse))),
    [favorites],
  );
  const queueIds = useMemo(() => new Set(queue.map((q) => q.id)), [queue]);

  const primaryLang: BibleLang = displayMode === "ta" ? "ta" : "en";
  const showingRecent = !query.trim() && filterChip !== "favorites" && recent.length > 0;

  const activeVerseHit = results[activeIdx]?.hit;
  const crossRefs = useMemo(
    () =>
      activeVerseHit
        ? getCrossReferences(
            activeVerseHit.book,
            activeVerseHit.chapter,
            activeVerseHit.verse,
            primaryLang,
          )
        : [],
    [activeVerseHit?.book, activeVerseHit?.chapter, activeVerseHit?.verse, primaryLang],
  );

  const rows = useMemo(() => {
    const chunks: { hits: DisplayHit[]; startIndex: number }[] = [];
    for (let i = 0; i < results.length; i += cols) {
      chunks.push({
        hits: results.slice(i, i + cols),
        startIndex: i,
      });
    }
    return chunks;
  }, [results, cols]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 165,
    overscan: 3,
  });

  const scrollToVerseIndex = (idx: number) => {
    selectIdx(idx);
    const rowIdx = Math.floor(idx / cols);
    virtualizer.scrollToIndex(rowIdx, { align: "start" });
  };

  const chapterMeta = chapterCtx ? BIBLE_BOOKS[chapterCtx.book] : null;
  const activeRange = fromBook != null || toBook != null;
  const hasActiveFilter = filterChip !== "all" || activeRange || Boolean(activeCustomMeta);

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {/* Row 1: Mode + Search with Live Suggestions + Voice Mic + Version Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/20 px-2 py-1.5">
        <BookOpen className="h-4 w-4 shrink-0 text-primary" />
        <Select value={searchMode} onValueChange={(v) => setSearchMode(v as SearchMode)}>
          <SelectTrigger className="h-8 w-[118px] shrink-0 text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="reference">
              <Hash className="mr-1.5 inline h-3 w-3" /> Reference
            </SelectItem>
            <SelectItem value="verse">
              <Search className="mr-1.5 inline h-3 w-3" /> Verse Text
            </SelectItem>
          </SelectContent>
        </Select>

        {/* Search box + floating Tanglish/word/history dropdown */}
        <div ref={searchContainerRef} className="relative min-w-[160px] flex-1">
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              setBibleSearch({ query: val });
              setShowSuggestions(true);
              setSugHighlightIdx(-1);
              if (filterChip === "queue") setFilterChip("all");
            }}
            onFocus={() => setShowSuggestions(true)}
            onClick={() => setShowSuggestions(true)}
            onKeyDown={handleSearchKeyDown}
            placeholder={
              searchMode === "reference"
                ? "John 3:16, aathi 1, anbu, yesu, அன்பு"
                : "anbu, yesu, love, grace, இயேசு…"
            }
            className={cn("h-8 pr-14 text-sm", voice.listening && "border-rose-500 ring-1 ring-rose-500/40")}
          />
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            {query && (
              <button
                type="button"
                title="Clear search"
                onClick={() => {
                  setQuery("");
                  setBibleSearch({ query: "" });
                  setSugHighlightIdx(-1);
                  inputRef.current?.focus();
                  setShowSuggestions(true);
                }}
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={voice.toggle}
              title={voice.listening ? "Stop voice search" : "Voice-to-Verse search"}
              className={cn(
                "inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded transition",
                voice.listening
                  ? "animate-pulse bg-rose-500/20 text-rose-500"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {voice.listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
            </button>
          </div>

          {showSuggestions && (
            <BibleSuggestionsDropdown
              query={query}
              suggestions={suggestions}
              history={searchHistory}
              highlightIdx={sugHighlightIdx}
              onSelect={handleSelectSuggestion}
              onDeleteHistory={removeHistory}
              onClearHistory={clearHistory}
            />
          )}
        </div>

        {/* Translation / Display Mode Switcher */}
        <div className="inline-flex overflow-hidden rounded-md border border-border/70 bg-background text-[11px]">
          {(["en", "ta", "both"] as DisplayMode[]).map((m) => (
            <button
              key={m}
              onClick={() => {
                void setDisplayMode(m);
                if (m !== "both") void setLang(m);
              }}
              className={cn(
                "cursor-pointer px-2 py-1 transition-colors",
                displayMode === m
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:bg-accent",
              )}
              title={
                m === "en"
                  ? "KJV English (Alt+E)"
                  : m === "ta"
                    ? "BSI Tamil (Alt+T)"
                    : "Parallel KJV + BSI Tamil (Alt+B)"
              }
            >
              {m === "en" ? "KJV" : m === "ta" ? "தமிழ்" : "KJV+த"}
            </button>
          ))}
        </div>

        {/* Clean single Filters popover button (hides OT/NT/Fav/Recent/Queue/Book Range/Versions clutter) */}
        <div ref={filtersRef} className="relative">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            title="Filters, Book Range, Queue & Versions"
            className={cn(
              "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors",
              filtersOpen || hasActiveFilter
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border/70 bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden @sm:inline">Filters</span>
            {hasActiveFilter && (
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            )}
          </button>

          {filtersOpen && (
            <div className="absolute right-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-border bg-popover p-2.5 text-xs text-popover-foreground shadow-2xl space-y-2.5">
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Scope & Lists
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "ot", label: "OT" },
                      { id: "nt", label: "NT" },
                      { id: "favorites", label: `Favorites${favorites.length ? ` (${favorites.length})` : ""}` },
                      { id: "recent", label: "Recent" },
                      { id: "queue", label: `Queue${queue.length ? ` (${queue.length})` : ""}` },
                    ] as { id: FilterChip; label: string }[]
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => {
                        setFilterChip(chip.id);
                        setFiltersOpen(false);
                      }}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                        filterChip === chip.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {chip.id === "queue" && <ListMusic className="h-3 w-3" />}
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 border-t border-border/60 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowBookRange((v) => !v);
                    setFiltersOpen(false);
                  }}
                  className={cn(
                    "inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors",
                    showBookRange || activeRange
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Book Range{activeRange ? " ●" : ""}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFiltersOpen(false);
                    setVersionsOpen(true);
                  }}
                  className={cn(
                    "inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors",
                    activeCustomMeta
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <BookOpen className="h-3 w-3" />
                  {activeCustomMeta ? activeCustomMeta.name : "Versions"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Optional Book Range Picker (only shown when explicitly toggled) */}
      {showBookRange && (
        <BookRangeFilter
          lang={primaryLang}
          fromBook={fromBook}
          toBook={toBook}
          onChange={(f, t) => {
            setFromBook(f);
            setToBook(t);
            if (filterChip === "ot" || filterChip === "nt") setFilterChip("all");
          }}
          onClear={() => {
            setFromBook(undefined);
            setToBook(undefined);
            setShowBookRange(false);
          }}
        />
      )}

      {/* Single Ultra-Slim Context Strip (merges Chapter Nav + Match Stats + Active Filter + Queue badge) */}
      <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/10 px-2.5 text-[10px] text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          {chapterCtx && chapterMeta && results.length > 0 && filterChip !== "queue" ? (
            <>
              <button
                type="button"
                disabled={chapterCtx.chapter <= 1}
                onClick={() => navigateChapter(-1)}
                title="Previous chapter"
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="truncate font-semibold text-foreground/90">
                {primaryLang === "ta" ? chapterMeta.nameTa : chapterMeta.name} {chapterCtx.chapter}
              </span>
              <button
                type="button"
                disabled={chapterCtx.chapter >= chapterMeta.chapters}
                onClick={() => navigateChapter(+1)}
                title="Next chapter"
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="opacity-50">·</span>
              <span>{results.length} verses</span>
              <div ref={verseJumpRef} className="relative">
                <button
                  type="button"
                  onClick={() => setVerseJumpOpen((v) => !v)}
                  className="ml-0.5 cursor-pointer rounded border border-border/60 bg-background px-1.5 py-px text-[9px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  Jump ▾
                </button>
                {verseJumpOpen && (
                  <div className="absolute left-0 top-full z-50 mt-1 grid w-64 max-h-52 grid-cols-6 gap-1 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-2xl">
                    {results.map((d, idx) => (
                      <button
                        key={d.hit.verse}
                        type="button"
                        onClick={() => {
                          scrollToVerseIndex(idx);
                          setVerseJumpOpen(false);
                        }}
                        className={cn(
                          "h-6 cursor-pointer rounded text-[10px] font-medium transition-colors",
                          activeIdx === idx
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted/40 text-foreground hover:bg-accent",
                        )}
                      >
                        {d.hit.verse}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : loading && results.length === 0 ? (
            <span>Loading bible…</span>
          ) : filterChip === "queue" ? (
            <span className="font-medium text-foreground/85">
              Queue · {queue.length} verse{queue.length === 1 ? "" : "s"}
            </span>
          ) : showingRecent && !query.trim() ? (
            <span>Recent verses · {results.length}</span>
          ) : searchMeta ? (
            <>
              <span className="font-medium text-foreground/85">
                {searchMeta.total} match{searchMeta.total === 1 ? "" : "es"}
                {searchMeta.total > results.length ? ` (top ${results.length})` : ""}
              </span>
              {searchMeta.total > 0 && (
                <span className="opacity-70">
                  · OT {searchMeta.otCount} / NT {searchMeta.ntCount}
                </span>
              )}
              <span className="hidden @sm:inline opacity-50">· {searchMeta.ms.toFixed(1)}ms</span>
            </>
          ) : (
            <span>{results.length} result{results.length === 1 ? "" : "s"}</span>
          )}

          {/* Active filter chip (only shown when non-default, 1-click clear) */}
          {filterChip !== "all" && (
            <button
              type="button"
              onClick={() => setFilterChip("all")}
              className="ml-1 inline-flex cursor-pointer items-center gap-1 rounded-full bg-primary/15 px-1.5 py-px text-[9px] font-semibold uppercase text-primary hover:bg-primary/25"
              title="Clear filter"
            >
              {filterChip} <X className="h-2.5 w-2.5" />
            </button>
          )}
          {activeRange && (
            <button
              type="button"
              onClick={() => {
                setFromBook(undefined);
                setToBook(undefined);
                setShowBookRange(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-primary/15 px-1.5 py-px text-[9px] font-semibold text-primary hover:bg-primary/25"
              title="Clear book range"
            >
              Range <X className="h-2.5 w-2.5" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {queue.length > 0 && filterChip !== "queue" && (
            <button
              type="button"
              onClick={() => setFilterChip("queue")}
              className="inline-flex cursor-pointer items-center gap-1 rounded bg-muted/60 px-1.5 py-px text-[9px] font-medium text-foreground/80 hover:bg-accent"
            >
              <ListMusic className="h-2.5 w-2.5" /> {queue.length}
            </button>
          )}
          <span className="inline-flex items-center gap-1 opacity-75">
            <Languages className="h-3 w-3" />
            {displayMode === "both" ? "Parallel" : primaryLang === "en" ? "KJV" : "BSI தமிழ்"}
          </span>
        </div>
      </div>

      {/* Multi-part long verse stepper */}
      {splitState && splitState.parts.length > 1 && (
        <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px]">
          <span className="font-medium text-amber-400">
            Long verse split · Part {splitState.partIdx + 1} / {splitState.parts.length}
          </span>
          <div className="flex items-center gap-1">
            {splitState.parts.map((_, pIdx) => (
              <button
                key={pIdx}
                type="button"
                onClick={() => project(splitState.base, pIdx)}
                className={cn(
                  "cursor-pointer rounded px-2 py-0.5 text-[10px] font-semibold",
                  pIdx === splitState.partIdx
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background hover:bg-accent",
                )}
              >
                {pIdx + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Multi-select combined projection bar */}
      {selectedRange.length >= 2 && (
        <div className="flex items-center justify-between border-b border-primary/30 bg-primary/10 px-2.5 py-1.5 text-xs">
          <span className="font-medium text-primary">
            {selectedRange.length} verses selected (Shift+Click / Shift+↓)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedRange([])}
              className="cursor-pointer rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={projectCombinedSelected}
              className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-2.5 py-0.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
            >
              <Send className="h-3 w-3" /> Project Combined
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="border-b border-border px-2 py-1 text-[11px] text-destructive">{error}</div>
      )}

      {/* Main Content Area: Queue view OR Virtualized Verse Grid */}
      <div
        ref={listRef}
        onScroll={handleListScroll}
        className="min-h-0 flex-1 overflow-y-auto p-2"
        style={{ contain: "strict" }}
      >
        {filterChip === "queue" ? (
          <BibleQueueView
            queue={queue}
            displayMode={displayMode}
            projectedRef={projectedRef}
            onProject={projectQueuedVerse}
            onMove={moveQueueItem}
            onRemove={removeFromQueue}
            onClear={clearQueue}
          />
        ) : (
          <>
            {loading && results.length === 0 && (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading bible…
              </div>
            )}
            {!loading && !results.length && (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                No matches. Try a book name, abbreviation, Tamil, Tanglish (anbu, yesu), or any phrase.
              </div>
            )}

            {results.length > 0 && (
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  if (!row) return null;

                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${virtualRow.start}px)`,
                        paddingBottom: "0.75rem",
                      }}
                    >
                      <div
                        className={cn(
                          "grid items-stretch gap-3",
                          cols === 3 ? "grid-cols-3" : cols === 2 ? "grid-cols-2" : "grid-cols-1",
                        )}
                      >
                        {row.hits.map((dh, colIdx) => {
                          const i = row.startIndex + colIdx;
                          const h = dh.hit;
                          const pair = dh.pair;
                          const stableKey = favKey(h.book, h.chapter, h.verse);
                          const isFav = fav.has(stableKey);
                          const isQueued = queueIds.has(stableKey);
                          const isRangeSelected = selectedRange.includes(i);
                          const refPrimary = `${h.bookNameLocal} ${h.chapter}:${h.verse}`;
                          const refSecondary = pair
                            ? `${pair.bookNameLocal} ${pair.chapter}:${pair.verse}`
                            : null;
                          const isProjected =
                            matchesExactVerseRef(projectedRef, refPrimary) ||
                            (refSecondary ? matchesExactVerseRef(projectedRef, refSecondary) : false);
                          const isActive = activeIdx === i;

                          return (
                            <VerseCard
                              key={stableKey}
                              dh={dh}
                              isFav={isFav}
                              isQueued={isQueued}
                              isRangeSelected={isRangeSelected}
                              refPrimary={refPrimary}
                              refSecondary={refSecondary}
                              isProjected={isProjected}
                              isActive={isActive}
                              primaryLang={primaryLang}
                              onSelect={(shift) => selectIdx(i, shift)}
                              onProject={() => project(dh)}
                              onToggleQueue={() => {
                                if (isQueued) {
                                  removeFromQueue(stableKey);
                                  toast.info("Removed from verse queue");
                                } else {
                                  const meta = BIBLE_BOOKS[h.book];
                                  addToQueue({
                                    book: h.book,
                                    chapter: h.chapter,
                                    verse: h.verse,
                                    refEn: `${meta.name} ${h.chapter}:${h.verse}`,
                                    refTa: `${meta.nameTa} ${h.chapter}:${h.verse}`,
                                    textEn:
                                      primaryLang === "en"
                                        ? h.text
                                        : (pair?.text ?? enData?.[h.book]?.[h.chapter - 1]?.[h.verse - 1] ?? ""),
                                    textTa:
                                      primaryLang === "ta"
                                        ? h.text
                                        : (pair?.text ?? taData?.[h.book]?.[h.chapter - 1]?.[h.verse - 1] ?? ""),
                                  });
                                  addRunSheetItem({
                                    kind: "bible",
                                    title: `${meta.name} ${h.chapter}:${h.verse}`,
                                    subtitle: `${meta.nameTa} ${h.chapter}:${h.verse}`,
                                    payload: { book: h.book, chapter: h.chapter, verse: h.verse },
                                  });
                                  toast.success(`Added ${meta.name} ${h.chapter}:${h.verse} to Queue & Run Sheet`);
                                }
                              }}
                              onToggleFav={() => {
                                if (isFav) removeFavorite(stableKey);
                                else
                                  addFavorite({
                                    lang: primaryLang,
                                    book: h.book,
                                    chapter: h.chapter,
                                    verse: h.verse,
                                    ref: `${h.bookName} ${h.chapter}:${h.verse}`,
                                    text: h.text,
                                  });
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {!query.trim() && filterChip === "all" && favorites.length > 0 && (
              <div className="mt-4 border-t border-border pt-3">
                <div className="px-1 pb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Favorites
                </div>
                <div className="grid grid-cols-1 items-stretch gap-2 @md:grid-cols-2 @3xl:grid-cols-3">
                  {favorites.slice(0, 30).map((f) => (
                    <button
                      key={f.id}
                      onClick={() =>
                        projectVerseAt({ book: f.book, chapter: f.chapter, verse: f.verse })
                      }
                      className="flex h-full cursor-pointer flex-col gap-1 rounded-md border border-border bg-card px-2.5 py-2 text-left hover:border-primary/40 hover:bg-accent/40"
                    >
                      <div className="text-[11px] font-semibold text-primary">{f.ref}</div>
                      <div className="whitespace-pre-wrap text-xs text-muted-foreground">{f.text}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Cross-References Bar for Active Verse */}
      {crossRefs.length > 0 && filterChip !== "queue" && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-border bg-muted/20 px-2.5 py-1.5 text-[10px]">
          <span className="font-semibold uppercase tracking-wider text-muted-foreground">
            Related:
          </span>
          {crossRefs.map((cr) => (
            <button
              key={`${cr.book}:${cr.chapter}:${cr.verse}`}
              type="button"
              onClick={() => {
                const q = `${BIBLE_BOOKS[cr.book].name} ${cr.chapter}:${cr.verse}`;
                setSearchMode("reference");
                setQuery(q);
                setBibleSearch({ query: q, searchMode: "reference" });
                void projectVerseAt({ book: cr.book, chapter: cr.chapter, verse: cr.verse });
              }}
              className="cursor-pointer rounded-full border border-border bg-background px-2 py-0.5 font-medium text-primary transition hover:border-primary/60 hover:bg-primary/10"
            >
              {cr.label}
            </button>
          ))}
        </div>
      )}

      <BibleVersionsDialog open={versionsOpen} onOpenChange={setVersionsOpen} />
    </div>
  );
}

function HighlightedVerseText({
  text,
  terms,
  isTamil,
}: {
  text: string;
  terms?: string[];
  isTamil?: boolean;
}) {
  if (!terms || terms.length === 0) return <>{text}</>;
  const clean = Array.from(
    new Set(terms.map((t) => t.normalize("NFC").trim()).filter((t) => t.length >= 1)),
  );
  if (clean.length === 0) return <>{text}</>;
  try {
    const escaped = clean
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = text.split(regex);
    return (
      <>
        {parts.map((part, i) => {
          const isMatch = clean.some((term) => part.toLowerCase() === term.toLowerCase());
          return isMatch ? (
            <mark
              key={i}
              className={cn(
                "rounded-sm px-0.5 font-semibold text-foreground",
                isTamil ? "bg-sky-400/30" : "bg-amber-400/35",
              )}
            >
              {part}
            </mark>
          ) : (
            part
          );
        })}
      </>
    );
  } catch {
    return <>{text}</>;
  }
}

const VerseCard = memo(function VerseCard({
  dh,
  isFav,
  isQueued,
  isRangeSelected,
  refPrimary,
  refSecondary,
  isProjected,
  isActive,
  primaryLang,
  onSelect,
  onProject,
  onToggleQueue,
  onToggleFav,
}: {
  dh: DisplayHit;
  isFav: boolean;
  isQueued: boolean;
  isRangeSelected: boolean;
  refPrimary: string;
  refSecondary: string | null;
  isProjected: boolean;
  isActive: boolean;
  primaryLang: BibleLang;
  onSelect: (shift: boolean) => void;
  onProject: () => void;
  onToggleQueue: () => void;
  onToggleFav: () => void;
}) {
  const h = dh.hit;
  const pair = dh.pair;
  const oppositeMatchBadge =
    h.matchedLang && h.matchedLang !== "both" && h.matchedLang !== primaryLang
      ? h.matchedLang === "ta"
        ? "TA match"
        : "EN match"
      : null;

  return (
    <div
      onClick={(e) => {
        if (e.shiftKey) {
          onSelect(true);
          return;
        }
        onSelect(false);
        onProject();
      }}
      className={cn(
        "group relative flex h-full cursor-pointer flex-col rounded-lg border bg-card transition-colors duration-100",
        "hover:border-primary/70 hover:bg-card",
        isProjected
          ? "border-2 border-primary ring-1 ring-primary/40"
          : isRangeSelected
            ? "border-2 border-sky-400 ring-1 ring-sky-400/30"
            : isActive
              ? "border-primary/65"
              : "border-border/60",
      )}
    >
      <div className="flex items-center gap-1.5 rounded-t-[inherit] border-b border-border/60 bg-muted/40 px-2 py-1">
        <span className="truncate text-[11px] font-bold tracking-tight text-primary">
          {refSecondary ? `${refPrimary} / ${refSecondary}` : refPrimary}
        </span>
        {oppositeMatchBadge && (
          <span
            className={cn(
              "shrink-0 rounded px-1 py-px text-[9px] font-semibold",
              h.matchedLang === "ta"
                ? "bg-sky-500/15 text-sky-400"
                : "bg-amber-500/15 text-amber-400",
            )}
          >
            {oppositeMatchBadge}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {isFav && <Star className="h-3 w-3 fill-amber-500 text-amber-500" />}
          {isProjected && (
            <span className="inline-flex items-center gap-1 rounded bg-primary px-1 py-px text-[9px] font-bold uppercase text-primary-foreground">
              <span className="h-1 w-1 animate-pulse rounded-full bg-primary-foreground" />
              Live
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-1.5 px-2.5 py-2.5">
        <p className="whitespace-pre-wrap text-[13.5px] leading-[1.6] text-foreground/95">
          <HighlightedVerseText
            text={h.text}
            terms={h.matched}
            isTamil={primaryLang === "ta"}
          />
        </p>
        {pair && (
          <div className="border-t border-dashed border-border/50 pt-1.5">
            <p className="whitespace-pre-wrap text-[12.5px] leading-[1.55] text-muted-foreground">
              <HighlightedVerseText
                text={pair.text}
                terms={h.matched}
                isTamil={primaryLang !== "ta"}
              />
            </p>
          </div>
        )}
      </div>

      <div className="mt-auto flex items-center gap-0.5 rounded-b-[inherit] border-t border-border/40 bg-muted/20 px-1.5 py-1">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFav();
          }}
          className={cn(
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition",
            isFav
              ? "text-amber-500 hover:bg-amber-500/10"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
          title={isFav ? "Remove favorite" : "Add favorite"}
        >
          <Star className={cn("h-3.5 w-3.5", isFav && "fill-current")} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleQueue();
          }}
          className={cn(
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition",
            isQueued
              ? "text-emerald-500 hover:bg-emerald-500/10"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
          title={isQueued ? "Remove from queue" : "Add to service verse queue"}
        >
          {isQueued ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onSelect(false);
            onProject();
          }}
          className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground transition hover:opacity-90"
          title="Project verse (Enter)"
        >
          <Send className="h-3 w-3" /> Project
        </button>
      </div>
    </div>
  );
});
