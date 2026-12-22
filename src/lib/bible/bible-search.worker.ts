import { fullTextSearchWithMeta, type BibleSearchOptions, type BibleSearchResponse } from "./search";
import type { BibleData, BibleLang } from "./loader";

interface InitMessage {
  type: "INIT";
  enData: BibleData | null;
  taData: BibleData | null;
}

interface SearchMessage {
  type: "SEARCH";
  reqId: number;
  query: string;
  primaryLang: BibleLang;
  limit: number;
  options?: BibleSearchOptions;
}

type WorkerRequest = InitMessage | SearchMessage;

interface SearchResultMessage {
  type: "RESULT";
  reqId: number;
  response: BibleSearchResponse;
}

let enData: BibleData | null = null;
let taData: BibleData | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === "INIT") {
    enData = msg.enData;
    taData = msg.taData;
    return;
  }
  if (msg.type === "SEARCH") {
    const primary = msg.primaryLang === "ta" ? taData : enData;
    const otherLang: BibleLang = msg.primaryLang === "ta" ? "en" : "ta";
    const other = otherLang === "ta" ? taData : enData;

    if (!primary) {
      const empty: BibleSearchResponse = {
        hits: [],
        totalMatches: 0,
        otCount: 0,
        ntCount: 0,
        searchMs: 0,
      };
      (self as unknown as Worker).postMessage({
        type: "RESULT",
        reqId: msg.reqId,
        response: empty,
      } satisfies SearchResultMessage);
      return;
    }

    const response = fullTextSearchWithMeta(
      msg.query,
      primary,
      msg.primaryLang,
      msg.limit,
      other,
      otherLang,
      msg.options,
    );
    (self as unknown as Worker).postMessage({
      type: "RESULT",
      reqId: msg.reqId,
      response,
    } satisfies SearchResultMessage);
  }
};
