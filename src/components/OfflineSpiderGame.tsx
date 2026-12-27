import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';

type GameState = 'TITLE_MENU' | 'PLAYING' | 'GAME_OVER';

interface LifetimeStats {
  bestScore: number;
  totalVideos: number;
  totalWeb: number;
}

interface Obstacle {
  x: number;
  width: number;
  height: number;
  variant: 0 | 1 | 2;
}

interface Pickup {
  x: number;
  y: number;
  kind: 'video' | 'web';
  collected: boolean;
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
}

const STATS_STORAGE_KEY = 'buvaki_spider_game_stats_v1';
const LOGICAL_WIDTH = 720;
const LOGICAL_HEIGHT = 200;
const GROUND_Y = 166;
const SPIDER_X = 72;
const SPIDER_HEIGHT = 26;
const GRAVITY = 1780;
const JUMP_VELOCITY = -605;
const BASE_SPEED = 290;
const MAX_SPEED = 560;
const PIXEL_COLOR = '#535353';
const LIGHT_PIXEL = '#d8d8d8';

function readLifetimeStats(): LifetimeStats {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { bestScore: 0, totalVideos: 0, totalWeb: 0 };
  }
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return { bestScore: 0, totalVideos: 0, totalWeb: 0 };
    const parsed = JSON.parse(raw);
    return {
      bestScore: Math.max(0, Number(parsed?.bestScore) || 0),
      totalVideos: Math.max(0, Number(parsed?.totalVideos) || 0),
      totalWeb: Math.max(0, Number(parsed?.totalWeb) || 0),
    };
  } catch {
    return { bestScore: 0, totalVideos: 0, totalWeb: 0 };
  }
}

function writeLifetimeStats(stats: LifetimeStats): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
}

function formatScore(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(5, '0');
}

function playBeep(
  audioCtxRef: React.MutableRefObject<AudioContext | null>,
  freqStart: number,
  freqEnd: number,
  duration: number,
  volume = 0.05
): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  } catch {
    // Ignore audio errors
  }
}

// Crisp pixel-art corner cobweb + dangling spider for the idle title view
const IdleWebSpiderIcon: React.FC = () => (
  <svg
    width="64"
    height="84"
    viewBox="0 0 32 42"
    fill="none"
    shapeRendering="crispEdges"
    aria-hidden="true"
    className="select-none"
  >
    {/* Corner cobweb frame */}
    <rect x="0" y="0" width="22" height="1" fill={PIXEL_COLOR} />
    <rect x="0" y="0" width="1" height="21" fill={PIXEL_COLOR} />
    {/* Radial strands */}
    <path
      d="M1 1 L18 1 M1 1 L17 9 M1 1 L12 18 M1 1 L6 21 M1 1 L21 5"
      stroke={PIXEL_COLOR}
      strokeWidth="0.9"
    />
    {/* Web arc rungs */}
    <path
      d="M6 1 L5 5 L1 6 M11 1 L9 7 L5 11 L1 12 M16 1 L14 8 L9 14 L1 17"
      stroke={PIXEL_COLOR}
      strokeWidth="0.85"
    />
    {/* Broken silk drop thread */}
    <rect x="11" y="18" width="1" height="4" fill={PIXEL_COLOR} />
    <rect x="10" y="22" width="1" height="2" fill={PIXEL_COLOR} />
    {/* Tiny pixel spider below the broken thread */}
    <rect x="9" y="30" width="6" height="5" fill={PIXEL_COLOR} />
    <rect x="10" y="29" width="4" height="1" fill={PIXEL_COLOR} />
    <rect x="10" y="35" width="4" height="1" fill={PIXEL_COLOR} />
    {/* Eyes */}
    <rect x="10" y="32" width="1" height="1" fill="#ffffff" />
    <rect x="13" y="32" width="1" height="1" fill="#ffffff" />
    {/* Legs (4 left, 4 right) */}
    <rect x="7" y="29" width="2" height="1" fill={PIXEL_COLOR} />
    <rect x="6" y="30" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="6" y="31" width="3" height="1" fill={PIXEL_COLOR} />
    <rect x="5" y="32" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="6" y="33" width="3" height="1" fill={PIXEL_COLOR} />
    <rect x="5" y="34" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="7" y="35" width="2" height="1" fill={PIXEL_COLOR} />
    <rect x="6" y="36" width="1" height="1" fill={PIXEL_COLOR} />

    <rect x="15" y="29" width="2" height="1" fill={PIXEL_COLOR} />
    <rect x="17" y="30" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="15" y="31" width="3" height="1" fill={PIXEL_COLOR} />
    <rect x="18" y="32" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="15" y="33" width="3" height="1" fill={PIXEL_COLOR} />
    <rect x="18" y="34" width="1" height="1" fill={PIXEL_COLOR} />
    <rect x="15" y="35" width="2" height="1" fill={PIXEL_COLOR} />
    <rect x="17" y="36" width="1" height="1" fill={PIXEL_COLOR} />
  </svg>
);

function drawPixelCloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number
): void {
  const s = Math.max(1, Math.round(scale));
  ctx.save();
  ctx.strokeStyle = LIGHT_PIXEL;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x, y + 8 * s);
  ctx.lineTo(x + 36 * s, y + 8 * s);
  ctx.lineTo(x + 36 * s, y + 4 * s);
  ctx.lineTo(x + 30 * s, y + 4 * s);
  ctx.lineTo(x + 28 * s, y + 1 * s);
  ctx.lineTo(x + 22 * s, y + 1 * s);
  ctx.lineTo(x + 20 * s, y - 3 * s);
  ctx.lineTo(x + 12 * s, y - 3 * s);
  ctx.lineTo(x + 9 * s, y + 1 * s);
  ctx.lineTo(x + 4 * s, y + 1 * s);
  ctx.lineTo(x + 2 * s, y + 4 * s);
  ctx.lineTo(x, y + 4 * s);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawPixelWebPickup(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
): void {
  const r = 10;
  const spokes = 8;
  ctx.save();
  ctx.strokeStyle = PIXEL_COLOR;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    ctx.moveTo(cx, cy);
    ctx.lineTo(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r));
  }
  ctx.stroke();
  for (const ring of [0.45, 0.85]) {
    ctx.beginPath();
    for (let i = 0; i <= spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const rx = Math.round(cx + Math.cos(a) * r * ring);
      const ry = Math.round(cy + Math.sin(a) * r * ring);
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawPixelVideoPickup(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
): void {
  const w = 22;
  const h = 15;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = PIXEL_COLOR;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 3);
  ctx.fill();
  ctx.stroke();

  // Play triangle
  ctx.fillStyle = PIXEL_COLOR;
  ctx.beginPath();
  ctx.moveTo(cx - 2.5, cy - 4);
  ctx.lineTo(cx + 4, cy);
  ctx.lineTo(cx - 2.5, cy + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPixelBrokenCable(
  ctx: CanvasRenderingContext2D,
  obs: Obstacle
): void {
  const x = Math.round(obs.x);
  const base = GROUND_Y;
  const h = Math.round(obs.height);
  const top = base - h;

  ctx.save();
  ctx.fillStyle = PIXEL_COLOR;
  ctx.strokeStyle = PIXEL_COLOR;
  ctx.lineCap = 'square';

  const drawSingleCable = (cx: number, ch: number, lean: number) => {
    const ctop = base - ch;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx, base);
    ctx.quadraticCurveTo(cx + lean * 0.4, base - ch * 0.55, cx + lean, ctop + 6);
    ctx.stroke();

    // Frayed wire strands poking out of the cut cable end
    const tx = cx + lean;
    const ty = ctop + 6;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(tx - 1, ty);
    ctx.lineTo(tx - 4, ty - 7);
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 1, ty - 8);
    ctx.moveTo(tx + 1, ty);
    ctx.lineTo(tx + 3, ty - 7);
    ctx.moveTo(tx + 2, ty);
    ctx.lineTo(tx + 6, ty - 4);
    ctx.stroke();
  };

  if (obs.variant === 0) {
    drawSingleCable(x + 8, h, 3);
  } else if (obs.variant === 1) {
    drawSingleCable(x + 7, h, -3);
    drawSingleCable(x + 24, Math.max(22, h - 6), 4);
  } else {
    drawSingleCable(x + 8, Math.max(22, h - 5), 2);
    // Low secondary stub
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(x + 19, base);
    ctx.lineTo(x + 20, top + 14);
    ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x + 20, top + 14);
    ctx.lineTo(x + 23, top + 9);
    ctx.moveTo(x + 20, top + 14);
    ctx.lineTo(x + 17, top + 10);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPixelSpider(
  ctx: CanvasRenderingContext2D,
  x: number,
  yBottom: number,
  frame: number,
  isGrounded: boolean,
  crashed: boolean
): void {
  const bx = Math.round(x);
  const by = Math.round(yBottom - 12);

  ctx.save();
  const stride = !isGrounded || crashed ? 0 : Math.floor(frame) % 2;

  const drawLegSet = (
    legs: ReadonlyArray<{
      hipX: number;
      hipY: number;
      kneeX: number;
      kneeY: number;
      footX: number;
      dir: -1 | 1;
    }>,
    color: string,
    lineWidth: number,
    phaseOffset: number
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    legs.forEach((leg, idx) => {
      const lifted =
        !crashed && isGrounded && (idx + stride + phaseOffset) % 2 === 1;
      const stepY = crashed ? 0 : !isGrounded ? (idx === 0 || idx === 3 ? 2 : 0) : lifted ? 2.5 : 0;
      const swayX = lifted ? -leg.dir * 1 : !isGrounded && !crashed ? leg.dir * 1 : 0;
      ctx.beginPath();
      ctx.moveTo(bx + leg.hipX, by + leg.hipY);
      ctx.lineTo(bx + leg.kneeX + swayX * 0.5, by + leg.kneeY - (lifted ? 1.5 : 0));
      ctx.lineTo(bx + leg.footX + swayX, yBottom - stepY);
      ctx.stroke();
    });
  };

  // Back 4 legs (drawn behind body in slightly lighter tone so all 8 read clearly)
  const backLegs: ReadonlyArray<{
    hipX: number;
    hipY: number;
    kneeX: number;
    kneeY: number;
    footX: number;
    dir: -1 | 1;
  }> = [
    { hipX: -11, hipY: -1, kneeX: -20, kneeY: -1, footX: -24, dir: -1 },
    { hipX: -6, hipY: 1, kneeX: -13, kneeY: 3, footX: -16, dir: -1 },
    { hipX: 2, hipY: 1, kneeX: 9, kneeY: 3, footX: 12, dir: 1 },
    { hipX: 6, hipY: -1, kneeX: 15, kneeY: -1, footX: 19, dir: 1 },
  ];
  drawLegSet(backLegs, '#858585', 1.6, 1);

  // Abdomen (rear larger pixel oval)
  ctx.fillStyle = PIXEL_COLOR;
  ctx.fillRect(bx - 13, by - 7, 13, 9);
  ctx.fillRect(bx - 11, by - 9, 9, 2);
  ctx.fillRect(bx - 11, by + 2, 9, 2);

  // Head
  ctx.fillRect(bx, by - 4, 8, 7);
  ctx.fillRect(bx + 1, by - 6, 5, 2);

  // Eye
  ctx.fillStyle = '#ffffff';
  if (crashed) {
    ctx.fillRect(bx + 4, by - 3, 2, 2);
    ctx.fillStyle = PIXEL_COLOR;
    ctx.fillRect(bx + 4, by - 3, 1, 1);
  } else {
    ctx.fillRect(bx + 4, by - 2, 2, 2);
  }

  // Front 4 legs (animated alternating stride in main pixel color)
  const frontLegs: ReadonlyArray<{
    hipX: number;
    hipY: number;
    kneeX: number;
    kneeY: number;
    footX: number;
    dir: -1 | 1;
  }> = [
    { hipX: -10, hipY: 2, kneeX: -17, kneeY: 2, footX: -20, dir: -1 },
    { hipX: -5, hipY: 3, kneeX: -10, kneeY: 5, footX: -12, dir: -1 },
    { hipX: 1, hipY: 3, kneeX: 6, kneeY: 5, footX: 8, dir: 1 },
    { hipX: 6, hipY: 2, kneeX: 13, kneeY: 2, footX: 16, dir: 1 },
  ];
  drawLegSet(frontLegs, PIXEL_COLOR, 1.8, 0);

  ctx.restore();
}

interface OfflineSpiderGameProps {
  onOpenDownloads?: () => void;
  onRetry?: () => void;
}

export const OfflineSpiderGame: React.FC<OfflineSpiderGameProps> = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats>(() =>
    readLifetimeStats()
  );

  const gameStateRef = useRef<GameState>('TITLE_MENU');
  const bestScoreRef = useRef(lifetimeStats.bestScore);
  bestScoreRef.current = lifetimeStats.bestScore;

  const simRef = useRef({
    spiderBottom: GROUND_Y,
    vy: 0,
    isGrounded: true,
    jumpBufferTimer: 0,
    legFrame: 0,
    speed: BASE_SPEED,
    distance: 0,
    bonusScore: 0,
    videos: 0,
    web: 0,
    groundScroll: 0,
    nextObstacleIn: 1.0,
    nextPickupIn: 0.9,
    obstacles: [] as Obstacle[],
    pickups: [] as Pickup[],
    clouds: [
      { x: 110, y: 52, scale: 1 },
      { x: 470, y: 78, scale: 0.9 },
    ] as Cloud[],
  });

  const resetSim = useCallback(() => {
    const s = simRef.current;
    s.spiderBottom = GROUND_Y;
    s.vy = 0;
    s.isGrounded = true;
    s.jumpBufferTimer = 0;
    s.legFrame = 0;
    s.speed = BASE_SPEED;
    s.distance = 0;
    s.bonusScore = 0;
    s.videos = 0;
    s.web = 0;
    s.groundScroll = 0;
    s.nextObstacleIn = 0.95;
    s.nextPickupIn = 0.85;
    s.obstacles = [];
    s.pickups = [];
    setScore(0);
  }, []);

  const triggerJump = useCallback(() => {
    const s = simRef.current;
    if (gameStateRef.current !== 'PLAYING') {
      resetSim();
      gameStateRef.current = 'PLAYING';
      setGameState('PLAYING');
      s.vy = JUMP_VELOCITY;
      s.isGrounded = false;
      playBeep(audioCtxRef, 320, 560, 0.08, 0.045);
      return;
    }

    if (s.isGrounded) {
      s.vy = JUMP_VELOCITY;
      s.isGrounded = false;
      s.jumpBufferTimer = 0;
      playBeep(audioCtxRef, 320, 560, 0.08, 0.045);
    } else {
      s.jumpBufferTimer = 0.14;
    }
  }, [resetSim]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        triggerJump();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [triggerJump]);

  useEffect(() => {
    if (gameState === 'TITLE_MENU') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    let rafId = 0;
    let lastTime = performance.now();

    const finishGame = () => {
      const s = simRef.current;
      gameStateRef.current = 'GAME_OVER';
      setGameState('GAME_OVER');
      const finalScore = Math.floor(s.distance * 0.1) + s.bonusScore;
      setScore(finalScore);
      playBeep(audioCtxRef, 200, 90, 0.18, 0.055);

      setLifetimeStats((prev) => {
        const next: LifetimeStats = {
          bestScore: Math.max(prev.bestScore, finalScore),
          totalVideos: prev.totalVideos + s.videos,
          totalWeb: prev.totalWeb + s.web,
        };
        bestScoreRef.current = next.bestScore;
        writeLifetimeStats(next);
        return next;
      });
    };

    const spawnArcPickups = (centerX: number) => {
      const s = simRef.current;
      // Clean arc of alternating web & video icons matching the minimalist aesthetic
      const pattern: Array<{ dx: number; dy: number; kind: 'video' | 'web' }> = [
        { dx: -68, dy: 66, kind: 'web' },
        { dx: -34, dy: 88, kind: 'video' },
        { dx: 0, dy: 102, kind: 'web' },
        { dx: 34, dy: 88, kind: 'web' },
        { dx: 68, dy: 66, kind: 'video' },
      ];
      for (const item of pattern) {
        s.pickups.push({
          x: centerX + item.dx,
          y: GROUND_Y - item.dy,
          kind: item.kind,
          collected: false,
        });
      }
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = simRef.current;

      if (gameStateRef.current === 'PLAYING') {
        s.speed = Math.min(MAX_SPEED, s.speed + dt * 7);
        s.distance += s.speed * dt;
        s.groundScroll = (s.groundScroll + s.speed * dt) % 48;
        s.legFrame += dt * (11 + (s.speed - BASE_SPEED) * 0.02);

        if (s.jumpBufferTimer > 0) s.jumpBufferTimer -= dt;
        s.vy += GRAVITY * dt;
        s.spiderBottom += s.vy * dt;

        if (s.spiderBottom >= GROUND_Y) {
          s.spiderBottom = GROUND_Y;
          s.vy = 0;
          s.isGrounded = true;
          if (s.jumpBufferTimer > 0) {
            s.vy = JUMP_VELOCITY;
            s.isGrounded = false;
            s.jumpBufferTimer = 0;
            playBeep(audioCtxRef, 320, 560, 0.08, 0.045);
          }
        }

        // Clouds
        for (const c of s.clouds) {
          c.x -= s.speed * 0.14 * dt;
          if (c.x < -60) c.x = LOGICAL_WIDTH + 30 + Math.random() * 140;
        }

        // Broken cables
        s.nextObstacleIn -= dt;
        if (s.nextObstacleIn <= 0) {
          const variant = Math.floor(Math.random() * 3) as 0 | 1 | 2;
          const height =
            variant === 0
              ? 30 + Math.random() * 10
              : variant === 1
              ? 32 + Math.random() * 10
              : 26 + Math.random() * 8;
          const width = variant === 1 ? 32 : variant === 2 ? 24 : 14;
          const spawnX = LOGICAL_WIDTH + 20;
          s.obstacles.push({
            x: spawnX,
            width,
            height,
            variant,
          });
          if (Math.random() < 0.45 && s.nextPickupIn <= 0.1) {
            spawnArcPickups(spawnX + width / 2);
            s.nextPickupIn = 2.6 + Math.random() * 1.4;
          }
          const minGap = Math.max(0.85, 1.55 - (s.speed - BASE_SPEED) / 500);
          s.nextObstacleIn = minGap + Math.random() * 0.65;
        }

        s.nextPickupIn -= dt;
        if (s.nextPickupIn <= 0) {
          const singleKind: 'video' | 'web' = Math.random() < 0.5 ? 'video' : 'web';
          s.pickups.push({
            x: LOGICAL_WIDTH + 30,
            y: GROUND_Y - (68 + Math.random() * 34),
            kind: singleKind,
            collected: false,
          });
          s.nextPickupIn = 1.6 + Math.random() * 1.1;
        }

        // Cable collision
        const spiderLeft = SPIDER_X - 10;
        const spiderRight = SPIDER_X + 7;
        for (const obs of s.obstacles) {
          obs.x -= s.speed * dt;
          const obsLeft = obs.x + 3;
          const obsRight = obs.x + obs.width - 3;
          const obsTop = GROUND_Y - obs.height + 6;
          if (
            spiderRight > obsLeft &&
            spiderLeft < obsRight &&
            s.spiderBottom > obsTop
          ) {
            finishGame();
            break;
          }
        }
        s.obstacles = s.obstacles.filter((o) => o.x + o.width > -40);

        // Valuables pickup
        const spiderCenterY = s.spiderBottom - SPIDER_HEIGHT * 0.5;
        for (const p of s.pickups) {
          p.x -= s.speed * dt;
          if (!p.collected) {
            const dx = SPIDER_X - p.x;
            const dy = spiderCenterY - p.y;
            if (dx * dx + dy * dy < 28 * 28) {
              p.collected = true;
              if (p.kind === 'video') {
                s.videos += 1;
                s.bonusScore += 25;
                playBeep(audioCtxRef, 560, 840, 0.09, 0.045);
              } else {
                s.web += 1;
                s.bonusScore += 15;
                playBeep(audioCtxRef, 680, 960, 0.07, 0.035);
              }
            }
          }
        }
        s.pickups = s.pickups.filter((p) => !p.collected && p.x > -40);

        setScore(Math.floor(s.distance * 0.1) + s.bonusScore);
      }

      // Render pure minimalist white canvas
      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      // Subtle clouds
      for (const c of s.clouds) {
        drawPixelCloud(ctx, Math.round(c.x), Math.round(c.y), c.scale);
      }

      // Crisp horizontal ground track + subtle scrolling floor pebbles
      ctx.strokeStyle = PIXEL_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      ctx.lineTo(LOGICAL_WIDTH, GROUND_Y);
      ctx.stroke();

      ctx.fillStyle = '#999999';
      for (let gx = -Math.round(s.groundScroll); gx < LOGICAL_WIDTH; gx += 48) {
        ctx.fillRect(gx + 6, GROUND_Y + 5, 4, 1);
        ctx.fillRect(gx + 19, GROUND_Y + 8, 2, 1);
        ctx.fillRect(gx + 34, GROUND_Y + 4, 6, 1);
      }

      // Valuables (webs & video icons)
      for (const p of s.pickups) {
        if (p.kind === 'video') {
          drawPixelVideoPickup(ctx, p.x, p.y);
        } else {
          drawPixelWebPickup(ctx, p.x, p.y);
        }
      }

      // Broken cables
      for (const obs of s.obstacles) {
        drawPixelBrokenCable(ctx, obs);
      }

      // Running pixel spider
      drawPixelSpider(
        ctx,
        SPIDER_X,
        s.spiderBottom,
        s.legFrame,
        s.isGrounded,
        gameStateRef.current === 'GAME_OVER'
      );

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [gameState]);

  const highScore = Math.max(lifetimeStats.bestScore, score);

  return (
    <div className="w-full flex-1 flex flex-col justify-center bg-white">
      {gameState === 'TITLE_MENU' ? (
        <button
          type="button"
          onClick={triggerJump}
          className="w-full max-w-[720px] mx-auto px-4 py-16 text-left focus:outline-none cursor-pointer group"
          aria-label="Press space or click to play"
        >
          <div className="max-w-[360px] mx-auto sm:ml-[18%]">
            <IdleWebSpiderIcon />
            <h1 className="mt-5 text-[24px] font-medium tracking-[-0.015em] text-[#202124] leading-tight">
              Press space to play
            </h1>
            <p className="mt-2.5 text-[12px] tracking-[0.04em] text-[#757575] uppercase">
              You are offline
            </p>
          </div>
        </button>
      ) : (
        <div className="w-full max-w-[720px] mx-auto px-4 py-8">
          {/* Minimal Chrome-Dino style score header */}
          <div className="flex items-center justify-end gap-3 text-[13px] font-mono font-semibold tracking-[0.08em] text-[#535353] tabular-nums select-none mb-1">
            <span>HI {formatScore(highScore)}</span>
            <span className="text-[#202124]">{formatScore(score)}</span>
          </div>

          <div className="relative w-full select-none touch-manipulation">
            <canvas
              ref={canvasRef}
              onPointerDown={triggerJump}
              role="application"
              aria-label="Offline spider jumping game. Press Space, Up Arrow, or tap to jump over broken cables and collect videos and web."
              className="block w-full h-auto cursor-pointer"
            />

            {gameState === 'GAME_OVER' && (
              <div className="absolute inset-x-0 top-5 flex flex-col items-center justify-center pointer-events-none">
                <p className="text-[14px] font-mono font-semibold tracking-[0.22em] text-[#535353] uppercase">
                  Game Over
                </p>
                <button
                  type="button"
                  onClick={triggerJump}
                  aria-label="Play again"
                  className="pointer-events-auto mt-3 w-9 h-9 rounded-full bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#535353] flex items-center justify-center transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="mt-4">
            <p className="text-[20px] font-medium tracking-[-0.015em] text-[#202124]">
              {gameState === 'GAME_OVER' ? 'Press space to restart' : 'Press space to play'}
            </p>
            <p className="mt-2 text-[12px] tracking-[0.04em] text-[#757575] uppercase">
              You are offline
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
