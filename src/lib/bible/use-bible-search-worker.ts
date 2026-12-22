import { useCallback, useEffect, useRef } from "react";
import type { BibleData, BibleLang } from "./loader";
import { fullTextSearchWithMeta, type BibleSearchOptions, type BibleSearchResponse } from "./search";

/**
 * Offloads Bible full-text search across all 31,102 verses to a Web Worker
 * with seamless synchronous fallback if Web Workers aren't available.
 */
export function useBibleSearchWorker(enData: BibleData | null, taData: BibleData | null) {
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const pendingRef = useRef<Map<number, (res: BibleSearchResponse) => void>>(new Map());
  const readyRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof Worker === "undefined") return;
    try {
      const w = new Worker(new URL("./bible-search.worker.ts", import.meta.url), {
        type: "module",
      });
      w.onmessage = (e: MessageEvent<{ type: "RESULT"; reqId: number; response: BibleSearchResponse }>) => {
        if (e.data?.type === "RESULT") {
          const resolve = pendingRef.current.get(e.data.reqId);
          if (resolve) {
            pendingRef.current.delete(e.data.reqId);
            resolve(e.data.response);
          }
        }
      };
      w.onerror = () => {
        readyRef.current = false;
      };
      workerRef.current = w;
      readyRef.current = true;
      return () => {
        w.terminate();
        workerRef.current = null;
        readyRef.current = false;
        pendingRef.current.clear();
      };
    } catch {
      readyRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (workerRef.current && readyRef.current && (enData || taData)) {
      try {
        workerRef.current.postMessage({ type: "INIT", enData, taData });
      } catch {
        readyRef.current = false;
      }
    }
  }, [enData, taData]);

  const executeSearch = useCallback(
    (
      query: string,
      primaryLang: BibleLang,
      limit: number,
      options?: BibleSearchOptions,
    ): Promise<BibleSearchResponse> => {
      const w = workerRef.current;
      if (w && readyRef.current) {
        const reqId = ++reqIdRef.current;
        return new Promise<BibleSearchResponse>((resolve) => {
          pendingRef.current.set(reqId, resolve);
          try {
            w.postMessage({ type: "SEARCH", reqId, query, primaryLang, limit, options });
          } catch {
            pendingRef.current.delete(reqId);
            const primary = primaryLang === "ta" ? taData : enData;
            const otherLang: BibleLang = primaryLang === "ta" ? "en" : "ta";
            const other = otherLang === "ta" ? taData : enData;
            resolve(
              primary
                ? fullTextSearchWithMeta(query, primary, primaryLang, limit, other, otherLang, options)
                : { hits: [], totalMatches: 0, otCount: 0, ntCount: 0, searchMs: 0 },
            );
          }
        });
      }
      const primary = primaryLang === "ta" ? taData : enData;
      const otherLang: BibleLang = primaryLang === "ta" ? "en" : "ta";
      const other = otherLang === "ta" ? taData : enData;
      return Promise.resolve(
        primary
          ? fullTextSearchWithMeta(query, primary, primaryLang, limit, other, otherLang, options)
          : { hits: [], totalMatches: 0, otCount: 0, ntCount: 0, searchMs: 0 },
      );
    },
    [enData, taData],
  );

  return { executeSearch };
}
