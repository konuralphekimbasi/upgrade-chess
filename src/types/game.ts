import type { Color, PieceSymbol, Square } from 'chess.js';

export type { Color, PieceSymbol, Square };

export type UpgradeType =
  | 'shield'
  | 'double_step'
  | 'armor_piercing'
  | 'gold_mine'
  | 'decoyGoldMine'
  | 'landmine'
  | 'freeze'
  | 'radar';

export type PlayerType = 'human' | 'ai';

export type GameMode = '2p' | 'bot-easy' | 'bot-medium' | 'bot-hard' | 'bot-extra-hard';

export interface GameModeOption {
  mode: GameMode;
  label: string;
}

export const GAME_MODE_OPTIONS: ReadonlyArray<GameModeOption> = [
  { mode: '2p', label: '2P' },
  { mode: 'bot-easy', label: 'BOT: KOLAY' },
  { mode: 'bot-medium', label: 'BOT: ORTA' },
  { mode: 'bot-hard', label: 'BOT: ZOR' },
  { mode: 'bot-extra-hard', label: 'BOT: EKSTRA ZOR' },
];

export type BoardTheme = 'vintage' | 'emerald' | 'slate';

export const GOLD_MINE_MAX_COINS = 4;

export interface PieceUpgrade {
  id: string;
  type: UpgradeType;
  /** Locked coins accumulated inside a Gold Mine vault (0..maxCoins) */
  storedCoins?: number;
  /** Target vault capacity for Gold Mine completion (default 4) */
  maxCoins?: number;
  /** Remaining uses for consumable buffs (shield, double_step) */
  charges?: number;
  purchasedOnTurn: number;
}

/**
 * Tracks all active upgrades per board square (e.g. "e4" -> [PieceUpgrade, ...]).
 * Relocated automatically when pieces move or castle, and cleared when captured.
 */
export type PieceModifiersMap = Record<string, PieceUpgrade[]>;

export interface UpgradeDefinition {
  type: UpgradeType;
  name: string;
  cost: number;
  eligiblePieces: PieceSymbol[];
  eligibleLabel: string;
  shortDesc: string;
  detailedDesc: string;
  accent: 'sky' | 'amber' | 'rose' | 'emerald' | 'yellow' | 'orange' | 'cyan' | 'lime';
}

export interface LandmineEntry {
  id: string;
  owner: Color;
  square: Square;
  placedOnTurn: number;
}

export interface DecoyGoldMineEntry {
  id: string;
  owner: Color;
  square: Square;
  placedOnTurn: number;
  /** Simulated vault counter (0..3) so it looks like a real Gold Mine to the opponent */
  fakeStoredCoins: number;
}

export interface FrozenTrapEntry {
  id: string;
  /** Owner of the frozen piece */
  owner: Color;
  /** Remaining turns for `owner` where this piece cannot move */
  turnsRemaining: number;
  source: 'freeze' | 'landmine';
}

export interface RadarRevealState {
  /** Enemy piece squares whose secret upgrades are revealed to this player */
  squares: Square[];
  /** Enemy landmine squares revealed to this player */
  mines: Square[];
  /** Enemy decoyGoldMine squares exposed as fake to this player */
  decoys: Square[];
}

export const CAPTURE_POINTS: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export type PromotionPiece = 'q' | 'r' | 'n' | 'b';

/** Down-promotion economy rewards: Queen +1, Rook (9-5) +4, Knight/Bishop (9-3) +6 Coin */
export const PROMOTION_BONUS_COINS: Record<PromotionPiece, number> = {
  q: 1,
  r: 4,
  n: 6,
  b: 6,
};

export interface PromotionAnimationState {
  id: string;
  square: Square;
  color: Color;
  promotedTo: PromotionPiece;
  stage: 'intro' | 'morph' | 'outro';
}

export const PIECE_NAMES_TR: Record<PieceSymbol, string> = {
  p: 'Piyon',
  n: 'At',
  b: 'Fil',
  r: 'Kale',
  q: 'Vezir',
  k: 'Şah',
};

export const COLOR_NAMES_TR: Record<Color, string> = {
  w: 'Beyaz',
  b: 'Siyah',
};

export const UPGRADE_CATALOG: Record<UpgradeType, UpgradeDefinition> = {
  shield: {
    type: 'shield',
    name: 'Kalkan',
    cost: 5,
    eligiblePieces: ['p', 'n', 'b', 'r', 'q'],
    eligibleLabel: 'Şah hariç • Maçta 1 kez',
    shortDesc: 'Maçta 1 kez alınır. 1 kez ele geçirilmeyi engeller ve saldırıyı püskürtür.',
    detailedDesc:
      'Her oyuncu maç boyunca yalnızca 1 kez satın alabilir. Rakip bu taşı almaya çalışırsa kalkan kırılır, taş yerinde kalır ve saldıran taş kendi karesine geri döner (sıra geçer).',
    accent: 'sky',
  },
  double_step: {
    type: 'double_step',
    name: 'Çift Adım',
    cost: 4,
    eligiblePieces: ['p', 'k', 'r'],
    eligibleLabel: 'Piyon / Şah / Kale',
    shortDesc: 'Tek seferliğine aynı turda 2 kez üst üste hamle yapar.',
    detailedDesc:
      'Bu taş hareket ettikten sonra (şah çekmediyse) aynı turda standart hareketini 2. kez tekrarlayabilir.',
    accent: 'amber',
  },
  armor_piercing: {
    type: 'armor_piercing',
    name: 'Zırh Delici',
    cost: 2,
    eligiblePieces: ['p', 'n', 'b', 'r', 'q', 'k'],
    eligibleLabel: 'Tüm taşlar (Şah dahil)',
    shortDesc: 'Rakip taşların Kalkanını yok sayarak doğrudan ele geçirir.',
    detailedDesc:
      'Şah dahil saldırabilen tüm taşlar kullanabilir: Kalkanlı bir rakip taşa saldırdığında kalkanı parçalar ve taşı anında tahtadan kaldırır.',
    accent: 'rose',
  },
  gold_mine: {
    type: 'gold_mine',
    name: 'Altın Madeni',
    cost: 1,
    eligiblePieces: ['p'],
    eligibleLabel: 'Sadece Piyon',
    shortDesc: '4 tur boyunca coin biriktirir (+4 Coin), sonra normal piyona döner.',
    detailedDesc:
      'Piyon sabit bir Altın Madenine dönüşür (hareket edemez, kalkan alamaz). Her turda kasasında +1 Coin biriktirir; 4/4 olunca +4 Coin verir ve normal piyona döner. 4 turdan önce rakip alırsa 1 + biriken tüm Coin ganimet olur!',
    accent: 'emerald',
  },
  decoyGoldMine: {
    type: 'decoyGoldMine',
    name: 'Sahte Maden',
    cost: 1,
    eligiblePieces: ['p'],
    eligibleLabel: 'Sadece Piyon',
    shortDesc: 'Kendi piyonunu sahte Altın Madenine dönüştürür; yağmalanınca +0 Coin verir.',
    detailedDesc:
      'Kendi piyonlarından birini blöf amaçlı Sahte Madene dönüştürür (hareket edemez, kalkan alamaz). Rakip için gerçek Altın Madeniyle tamamen aynı görünür; yağmalandığında dumanla kaybolur ve +0 Coin kazandırır. Radar ile sahte olduğu tespit edilebilir.',
    accent: 'yellow',
  },
  landmine: {
    type: 'landmine',
    name: 'Mayın',
    cost: 2,
    eligiblePieces: [],
    eligibleLabel: 'Boş kare (yarı saha)',
    shortDesc: 'Kendi yarı sahandaki boş kareye gizli mayın kurar (basan 1 tur donar).',
    detailedDesc:
      'Kendi yarı sahandaki (Beyaz: 1-4, Siyah: 5-8) boş bir kareye gizlice 8-bit kara mayını yerleştirir. Rakip taş (Şah hariç) bastığında patlar ve o taş 1 tur hareket edemez.',
    accent: 'orange',
  },
  freeze: {
    type: 'freeze',
    name: 'Dondurma',
    cost: 3,
    eligiblePieces: ['p', 'n', 'b', 'r'],
    eligibleLabel: 'Rakip (Şah/Vezir hariç)',
    shortDesc: 'Seçilen rakip taşı (Şah ve Vezir hariç) 1 tur dondurur.',
    detailedDesc:
      'Rakibin Şah ve Vezir dışındaki bir taşını 1 tur boyunca buz kalıbına hapseder. Donmuş taş hareket edemez ancak saldırıya uğrayıp alınabilir.',
    accent: 'cyan',
  },
  radar: {
    type: 'radar',
    name: 'Radar',
    cost: 1,
    eligiblePieces: ['p', 'n', 'b', 'r', 'q', 'k'],
    eligibleLabel: 'Rakip taş',
    shortDesc: 'Rakip taştaki gizli güçlendirmeleri ve komşu mayınları açığa çıkarır.',
    detailedDesc:
      'Seçilen rakip taşı tarar. Taşın üzerindeki gizli Kalkan, Çift Adım, Zırh Delici özelliklerini ve komşu karelerdeki gizli rakip mayınlarını yalnızca sana görünür kılar.',
    accent: 'lime',
  },
};

export const ARMOR_PIERCING_COST = UPGRADE_CATALOG.armor_piercing.cost;

export const UPGRADE_LIST: UpgradeDefinition[] = [
  UPGRADE_CATALOG.shield,
  UPGRADE_CATALOG.double_step,
  UPGRADE_CATALOG.armor_piercing,
  UPGRADE_CATALOG.gold_mine,
  UPGRADE_CATALOG.decoyGoldMine,
  UPGRADE_CATALOG.landmine,
  UPGRADE_CATALOG.freeze,
  UPGRADE_CATALOG.radar,
];

export type GameEventKind =
  | 'move'
  | 'capture'
  | 'upgrade'
  | 'shield_break'
  | 'armor_pierce'
  | 'gold_mine'
  | 'decoyGoldMine'
  | 'double_step'
  | 'landmine'
  | 'freeze'
  | 'radar'
  | 'check'
  | 'game_over';

export interface GameEventLog {
  id: string;
  turnNumber: number;
  actor: Color;
  kind: GameEventKind;
  message: string;
  san?: string;
  pointsDelta?: number;
  timestamp: number;
}

export type ToastVariant =
  | 'info'
  | 'success'
  | 'shield'
  | 'pierce'
  | 'gold'
  | 'warning'
  | 'danger';

export interface ToastNotification {
  id: string;
  title: string;
  subtitle?: string;
  variant: ToastVariant;
  /** Secret upgrade toasts are cleared immediately when turn changes */
  secretForColor?: Color;
}

export type BoardEffectKind =
  | 'shield_break'
  | 'armor_pierce'
  | 'points_gain'
  | 'gold_mine_payout'
  | 'gold_mine_complete'
  | 'gold_mine_raid'
  | 'upgrade_applied'
  | 'double_step_trigger'
  | 'en_passant'
  | 'mine_explosion'
  | 'decoy_triggered'
  | 'freeze_trap'
  | 'radar_scan'
  | 'ice_thaw';

export interface BoardEffect {
  id: string;
  kind: BoardEffectKind;
  square: Square;
  /** Used for attacker bounce-back visual on shield break */
  secondarySquare?: Square;
  label?: string;
  /** When set, floating FX displays the pixel coin icon alongside the value */
  coinsAmount?: number;
  upgradeType?: UpgradeType;
  /** Captured piece info used for Armor-Piercing sword-slash topple visual */
  capturedPiece?: PieceSymbol;
  capturedColor?: Color;
  createdAt: number;
}

export interface CheckmateDangerState {
  /** Player currently facing checkmate from a shielded checking piece who can save themselves with Armor Piercing */
  defenderColor: Color;
  /** Square of the shielded checking piece that must be pierced (or escaped) */
  targetSquare: Square;
}

export interface HeroicMoveAlert {
  id: string;
  color: Color;
  square: Square;
}

export interface DoubleStepState {
  activeSquare: Square;
  color: Color;
  step1From: Square;
}

export interface ForkAlert {
  id: string;
  knightSquare: Square;
  targets: Square[];
  color: Color;
}

export interface CheckAlert {
  id: string;
  kingSquare: Square;
  checkedColor: Color;
  /** Set when a Bishop is delivering diagonal check (direct or discovered) */
  bishopLaserFrom?: Square;
}

export interface SniperAnimationState {
  id: string;
  from: Square;
  to: Square;
  phase: 'aim' | 'fire';
  willBeBlocked: boolean;
  willPierce: boolean;
}

export type CastlingPhase =
  | 'king_step_1'
  | 'king_step_2'
  | 'rook_wheels'
  | 'rook_roll'
  | 'rook_retract';

export interface CastlingAnimationState {
  id: string;
  color: Color;
  side: 'k' | 'q';
  kingFrom: Square;
  kingMid: Square;
  kingTo: Square;
  rookFrom: Square;
  rookTo: Square;
  phase: CastlingPhase;
}

export type PieceMoveAnimKind =
  | 'pawn_ninja_dash'
  | 'pawn_katana'
  | 'bishop_sneak'
  | 'knight_jump'
  | 'knight_l_walk'
  | 'rook_slide'
  | 'rook_crush'
  | 'queen_medusa'
  | 'queen_glide';

export interface PieceMoveAnimationState {
  id: string;
  kind: PieceMoveAnimKind;
  piece: PieceSymbol;
  color: Color;
  from: Square;
  to: Square;
  phase: 'stare' | 'act' | 'eat_1' | 'eat_2' | 'eat_3' | 'shatter' | 'finish' | 'retract';
  capturedPiece?: PieceSymbol;
  capturedColor?: Color;
  /** En passant captured pawn square (may differ from `to`) */
  capturedSquare?: Square;
  /** Corner square for Knight smooth L-walk when path is clear */
  knightCorner?: Square;
}

export interface RookDustTrailEntry {
  id: string;
  square: Square;
  delayMs: number;
}

export type GameOverReason =
  | 'checkmate'
  | 'stalemate'
  | 'draw_threefold'
  | 'draw_insufficient'
  | 'draw_fifty_move'
  | 'draw_mutual'
  | 'draw';

export interface GameOverState {
  reason: GameOverReason;
  winner: Color | null;
  headline: string;
  detail: string;
  /** Retro arcade draw reason label ending in '...' (e.g. 'PAT...', 'YETERSİZ TAŞ...') */
  drawReason?: string;
  /** Square of the checkmated King (populated when reason === 'checkmate') */
  checkmatedKingSquare?: Square;
}

export interface MatchStats {
  totalMoves: number;
  pointsEarned: Record<Color, number>;
  pointsSpent: Record<Color, number>;
  upgradesBought: Record<Color, number>;
  shieldsBroken: number;
  armorPierces: number;
  goldMinePayouts: number;
}

export interface GameState {
  fen: string;
  turn: Color;
  turnNumber: number;
  scores: Record<Color, number>;
  /** Tracks one-time-per-match Shield purchase limit for each player */
  shieldPurchasedBy: Record<Color, boolean>;
  pieceModifiers: PieceModifiersMap;
  /** Secret landmines placed on empty squares in each player's own half */
  landmines: Record<string, LandmineEntry>;
  /** Bluff Decoy Gold Mines placed on empty own-half squares (look real to opponent, yield 0 Coin) */
  decoyGoldMines: Record<string, DecoyGoldMineEntry>;
  /** Pieces temporarily frozen/stunned by Freeze Trap or Landmine explosion (1 turn) */
  frozenByTrap: Record<string, FrozenTrapEntry>;
  /** Tracks 4-field FEN position occurrence counts for accurate 3-fold repetition draws */
  positionCounts: Record<string, number>;
  /** Hidden enemy upgrades, adjacent mines, and exposed decoy mines revealed via Radar */
  radarReveals: Record<Color, RadarRevealState>;
  /** Pieces captured BY each player (e.g. capturedBy.w contains black pieces White took) */
  capturedBy: Record<Color, PieceSymbol[]>;
  lastMove: { from: Square; to: Square; intercepted?: boolean } | null;
  doubleStep: DoubleStepState | null;
  checkmateDanger: CheckmateDangerState | null;
  forkAlert: ForkAlert | null;
  checkAlert: CheckAlert | null;
  heroicMoveAlert: HeroicMoveAlert | null;
  logs: GameEventLog[];
  toasts: ToastNotification[];
  effects: BoardEffect[];
  inCheck: boolean;
  gameOver: GameOverState | null;
  stats: MatchStats;
  players: Record<Color, PlayerType>;
}

export type GameAction =
  | { type: 'MAKE_MOVE'; from: Square; to: Square; promotion?: PieceSymbol }
  | { type: 'BUY_UPGRADE'; square: Square; upgradeType: UpgradeType }
  | { type: 'SKIP_DOUBLE_STEP' }
  | { type: 'CONCEDE_CHECKMATE_DANGER' }
  | { type: 'ACCEPT_DRAW'; offeredBy: Color }
  | { type: 'RESET_GAME'; options?: CreateGameOptions };

export interface CreateGameOptions {
  fen?: string;
  startingScores?: Record<Color, number>;
  players?: Record<Color, PlayerType>;
  initialModifiers?: PieceModifiersMap;
}
