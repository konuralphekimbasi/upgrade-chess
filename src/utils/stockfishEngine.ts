import type { PromotionPiece, Square } from '../types/game';

export interface StockfishCandidate {
  uci: string;
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  /** Centipawn score from side-to-move perspective (mates mapped to ±100000) */
  scoreCp: number;
  /** Positive = forced mate for side-to-move in N moves; negative = getting mated in |N| */
  mateIn?: number;
  depth: number;
  multipv: number;
  /** True when Stockfish emitted a fail-high/fail-low bound instead of an exact score */
  isBound?: boolean;
}

export type TopMovesProvider = (
  fen: string,
  movetimeMs?: number,
  timeoutMs?: number,
) => Promise<StockfishCandidate[]>;

const DEFAULT_SKILL_LEVEL = 17;
const DEFAULT_MULTI_PV = 5;
export const STOCKFISH_MOVETIME_MS = 600;
export const STOCKFISH_TIMEOUT_MS = 1500;

const VALID_SQUARE_RE = /^[a-h][1-8]$/;

function parseUciMove(
  uci: string,
): { from: Square; to: Square; promotion?: PromotionPiece } | null {
  if (uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  if (!VALID_SQUARE_RE.test(from) || !VALID_SQUARE_RE.test(to)) return null;

  const promoChar = uci[4];
  const promotion: PromotionPiece | undefined =
    promoChar === 'q' || promoChar === 'r' || promoChar === 'n' || promoChar === 'b'
      ? promoChar
      : undefined;

  return {
    from: from as Square,
    to: to as Square,
    ...(promotion ? { promotion } : {}),
  };
}

/**
 * Pure UCI parser for Stockfish `info` lines with `multipv`, `score cp`/`mate`, and `pv`.
 * Example: `info depth 12 seldepth 16 multipv 2 score cp 42 ... pv g8f6 d2d4`
 */
export function parseStockfishInfoLine(line: string): StockfishCandidate | null {
  if (!line.startsWith('info ')) return null;
  // Skip bound-only partial lines when exact scores are present; still allow normal info lines
  const pvMatch = /\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line);
  if (!pvMatch) return null;

  const parsedMove = parseUciMove(pvMatch[1]);
  if (!parsedMove) return null;

  const depthMatch = /\bdepth\s+(\d+)/.exec(line);
  const multipvMatch = /\bmultipv\s+(\d+)/.exec(line);
  const cpMatch = /\bscore\s+cp\s+(-?\d+)/.exec(line);
  const mateMatch = /\bscore\s+mate\s+(-?\d+)/.exec(line);

  if (!cpMatch && !mateMatch) return null;

  const depth = depthMatch ? Number(depthMatch[1]) : 1;
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const isBound = /\b(?:upperbound|lowerbound)\b/.test(line);

  let scoreCp = 0;
  let mateIn: number | undefined;
  if (mateMatch) {
    mateIn = Number(mateMatch[1]);
    if (mateIn > 0) {
      scoreCp = 100000 - mateIn * 100;
    } else if (mateIn < 0) {
      scoreCp = -100000 - mateIn * 100;
    } else {
      scoreCp = -100000;
    }
  } else if (cpMatch) {
    scoreCp = Number(cpMatch[1]);
  }

  return {
    uci: pvMatch[1],
    from: parsedMove.from,
    to: parsedMove.to,
    ...(parsedMove.promotion ? { promotion: parsedMove.promotion } : {}),
    scoreCp,
    ...(mateIn !== undefined ? { mateIn } : {}),
    depth,
    multipv,
    ...(isBound ? { isBound: true } : {}),
  };
}

function supportsWasm(): boolean {
  try {
    return (
      typeof WebAssembly === 'object' &&
      typeof WebAssembly.validate === 'function' &&
      WebAssembly.validate(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00))
    );
  } catch {
    return false;
  }
}

function resolveStockfishWorkerUrl(): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}stockfish/${supportsWasm() ? 'stockfish.wasm.js' : 'stockfish.js'}`;
}

interface PendingSearch {
  id: number;
  candidatesByPv: Map<number, StockfishCandidate>;
  timerId: number | null;
  resolve: (candidates: StockfishCandidate[]) => void;
}

/**
 * Lightweight browser Web Worker wrapper around Stockfish WASM/JS (`MultiPV=5`, `Skill Level=17`).
 * Guarantees non-blocking UI, clean cancellation on New Game / mode switch, and safe empty-list
 * fallback if the worker fails to load or exceeds `timeoutMs` (1500ms).
 */
class StockfishWorkerEngine {
  private worker: Worker | null = null;
  private initPromise: Promise<boolean> | null = null;
  private ready = false;
  private failed = false;
  private searchSeq = 0;
  private activeSearch: PendingSearch | null = null;
  private initResolvers: Array<(ok: boolean) => void> = [];
  private sawUciOk = false;

  private ensureInitialized(): Promise<boolean> {
    if (this.ready && this.worker) return Promise.resolve(true);
    if (this.failed || typeof Worker === 'undefined') return Promise.resolve(false);
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<boolean>((resolve) => {
      this.initResolvers.push(resolve);
      try {
        const url = resolveStockfishWorkerUrl();
        const worker = new Worker(url);
        this.worker = worker;

        worker.addEventListener('message', (event: MessageEvent) => {
          const line = typeof event.data === 'string' ? event.data.trim() : '';
          if (!line) return;
          this.handleWorkerLine(line);
        });

        worker.addEventListener('error', () => {
          this.markFailed();
        });

        worker.postMessage('uci');
      } catch {
        this.markFailed();
      }
    });

    return this.initPromise;
  }

  private markFailed(): void {
    this.failed = true;
    this.ready = false;
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore termination error
      }
      this.worker = null;
    }
    const resolvers = this.initResolvers;
    this.initResolvers = [];
    for (const r of resolvers) r(false);
    this.finishActiveSearch([]);
  }

  private handleWorkerLine(line: string): void {
    if (line === 'uciok' && !this.sawUciOk) {
      this.sawUciOk = true;
      this.worker?.postMessage(`setoption name Skill Level value ${DEFAULT_SKILL_LEVEL}`);
      this.worker?.postMessage(`setoption name MultiPV value ${DEFAULT_MULTI_PV}`);
      this.worker?.postMessage('isready');
      return;
    }

    if (line === 'readyok' && !this.ready) {
      this.ready = true;
      const resolvers = this.initResolvers;
      this.initResolvers = [];
      for (const r of resolvers) r(true);
      return;
    }

    const search = this.activeSearch;
    if (!search) return;

    if (line.startsWith('info ')) {
      const cand = parseStockfishInfoLine(line);
      if (cand && cand.multipv >= 1 && cand.multipv <= DEFAULT_MULTI_PV) {
        const prev = search.candidatesByPv.get(cand.multipv);
        const shouldReplace =
          !prev ||
          cand.depth > prev.depth ||
          (cand.depth === prev.depth && (!cand.isBound || Boolean(prev.isBound)));
        if (shouldReplace) {
          search.candidatesByPv.set(cand.multipv, cand);
        }
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const bestUci = parts[1];
      if (bestUci && bestUci !== '(none)' && search.candidatesByPv.size === 0) {
        const parsed = parseUciMove(bestUci);
        if (parsed) {
          search.candidatesByPv.set(1, {
            uci: bestUci,
            from: parsed.from,
            to: parsed.to,
            ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
            scoreCp: 0,
            depth: 1,
            multipv: 1,
          });
        }
      }
      const ranked = this.collectRankedCandidates(search);
      this.finishActiveSearch(ranked);
    }
  }

  private collectRankedCandidates(search: PendingSearch): StockfishCandidate[] {
    return Array.from(search.candidatesByPv.values())
      .sort((a, b) => a.multipv - b.multipv || b.scoreCp - a.scoreCp)
      .slice(0, DEFAULT_MULTI_PV);
  }

  private finishActiveSearch(results: StockfishCandidate[]): void {
    const search = this.activeSearch;
    if (!search) return;
    this.activeSearch = null;
    if (search.timerId !== null) {
      window.clearTimeout(search.timerId);
    }
    search.resolve(results);
  }

  /** Cancels any in-flight search cleanly (called on New Game or mode switch). */
  public cancelSearch(): void {
    if (!this.activeSearch) return;
    this.searchSeq += 1;
    try {
      this.worker?.postMessage('stop');
    } catch {
      // ignore
    }
    this.finishActiveSearch([]);
  }

  /** Cancels pending searches and clears Stockfish's internal hash for a fresh match. */
  public resetGame(): void {
    this.cancelSearch();
    if (this.ready && this.worker) {
      try {
        this.worker.postMessage('ucinewgame');
      } catch {
        // ignore
      }
    }
  }

  /**
   * Queries Stockfish for the top 5 candidate moves (`MultiPV=5`) for `fen`.
   * Resolves with `[]` on worker error or `timeoutMs` (1500ms) so caller safely falls back.
   */
  public async getTopMoves(
    fen: string,
    movetimeMs: number = STOCKFISH_MOVETIME_MS,
    timeoutMs: number = STOCKFISH_TIMEOUT_MS,
  ): Promise<StockfishCandidate[]> {
    if (typeof Worker === 'undefined' || this.failed) {
      return [];
    }

    this.cancelSearch();
    const mySeq = ++this.searchSeq;
    const startTs = Date.now();

    const initResult = await Promise.race<boolean>([
      this.ensureInitialized(),
      new Promise<boolean>((resolve) => {
        window.setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);

    if (!initResult || mySeq !== this.searchSeq || !this.worker) {
      return [];
    }

    const remainingTimeoutMs = Math.max(200, timeoutMs - (Date.now() - startTs));

    return new Promise<StockfishCandidate[]>((resolve) => {
      const search: PendingSearch = {
        id: mySeq,
        candidatesByPv: new Map<number, StockfishCandidate>(),
        timerId: null,
        resolve,
      };
      this.activeSearch = search;

      search.timerId = window.setTimeout(() => {
        if (this.activeSearch?.id !== mySeq) return;
        try {
          this.worker?.postMessage('stop');
        } catch {
          // ignore
        }
        const partial = this.collectRankedCandidates(search);
        this.finishActiveSearch(partial);
      }, remainingTimeoutMs);

      try {
        this.worker!.postMessage(`position fen ${fen}`);
        this.worker!.postMessage(`go movetime ${movetimeMs}`);
      } catch {
        this.finishActiveSearch([]);
      }
    });
  }
}

export const stockfishEngine = new StockfishWorkerEngine();

export const getTopMoves: TopMovesProvider = (
  fen,
  movetimeMs = STOCKFISH_MOVETIME_MS,
  timeoutMs = STOCKFISH_TIMEOUT_MS,
) => stockfishEngine.getTopMoves(fen, movetimeMs, timeoutMs);
