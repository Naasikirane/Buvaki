import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  HardDriveDownload,
  Play,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import spiderFallImg from '../assets/images/spider_offline_fall_1798399661187.jpg';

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
  sparkPhase: number;
}

interface Pickup {
  x: number;
  y: number;
  baseY: number;
  kind: 'video' | 'web';
  phase: number;
  collected: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatingLabel {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface CeilingWeb {
  x: number;
  size: number;
  depth: number;
}

const STATS_STORAGE_KEY = 'buvaki_spider_game_stats_v1';
const LOGICAL_WIDTH = 760;
const LOGICAL_HEIGHT = 240;
const GROUND_Y = 200;
const SPIDER_X = 96;
const SPIDER_RADIUS = 15;
const GRAVITY = 1750;
const JUMP_VELOCITY = -635;
const BASE_SPEED = 290;
const MAX_SPEED = 560;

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
    // Ignore quota errors
  }
}

function playTone(
  audioCtxRef: React.MutableRefObject<AudioContext | null>,
  muted: boolean,
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType = 'sine',
  volume = 0.08
): void {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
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

function drawMiniWeb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  stroke: string,
  lineWidth = 1.4
): void {
  const spokes = 6;
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  ctx.stroke();

  for (const ring of [0.45, 0.85]) {
    ctx.beginPath();
    for (let i = 0; i <= spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2;
      const rx = cx + Math.cos(angle) * radius * ring;
      const ry = cy + Math.sin(angle) * radius * ring;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawVideoPickup(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
): void {
  const w = 26;
  const h = 19;
  const r = 5;
  ctx.save();
  ctx.fillStyle = '#ff235a';
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, r);
  ctx.fill();

  // Play triangle
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cx - 3.5, cy - 4.5);
  ctx.lineTo(cx + 5, cy);
  ctx.lineTo(cx - 3.5, cy + 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBrokenCable(
  ctx: CanvasRenderingContext2D,
  obs: Obstacle,
  time: number
): void {
  const base = GROUND_Y;
  const top = GROUND_Y - obs.height;
  const cx = obs.x + obs.width / 2;

  ctx.save();
  // Ground plate / socket
  ctx.fillStyle = '#0f0f0f';
  ctx.beginPath();
  ctx.roundRect(obs.x - 2, base - 5, obs.width + 4, 5, 2);
  ctx.fill();

  if (obs.variant === 0) {
    // Standing snapped cable bending slightly forward
    ctx.strokeStyle = '#0f0f0f';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 2, base - 3);
    ctx.quadraticCurveTo(cx - 4, base - obs.height * 0.55, cx + 4, top + 6);
    ctx.stroke();

    // Frayed copper/red inner strands
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#ff235a';
    ctx.beginPath();
    ctx.moveTo(cx + 4, top + 6);
    ctx.lineTo(cx + 1, top - 1);
    ctx.moveTo(cx + 4, top + 6);
    ctx.lineTo(cx + 8, top);
    ctx.moveTo(cx + 4, top + 6);
    ctx.lineTo(cx + 10, top + 5);
    ctx.stroke();
  } else if (obs.variant === 1) {
    // Twin broken cable ends
    ctx.strokeStyle = '#0f0f0f';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 7, base - 3);
    ctx.quadraticCurveTo(cx - 10, base - obs.height * 0.5, cx - 5, top + 5);
    ctx.moveTo(cx + 7, base - 3);
    ctx.quadraticCurveTo(cx + 10, base - obs.height * 0.6, cx + 5, top + 9);
    ctx.stroke();

    // Sparks at the tips
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ff235a';
    ctx.beginPath();
    ctx.moveTo(cx - 5, top + 5);
    ctx.lineTo(cx - 9, top - 1);
    ctx.moveTo(cx - 5, top + 5);
    ctx.lineTo(cx - 1, top);
    ctx.moveTo(cx + 5, top + 9);
    ctx.lineTo(cx + 9, top + 3);
    ctx.stroke();
  } else {
    // Coiled low-wide cable snag
    ctx.strokeStyle = '#0f0f0f';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(obs.x + 2, base - 3);
    ctx.bezierCurveTo(
      obs.x + 4,
      top + 4,
      obs.x + obs.width - 4,
      top + 4,
      obs.x + obs.width - 4,
      top + 12
    );
    ctx.stroke();

    ctx.strokeStyle = '#ff235a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(obs.x + obs.width - 4, top + 12);
    ctx.lineTo(obs.x + obs.width + 2, top + 7);
    ctx.moveTo(obs.x + obs.width - 4, top + 12);
    ctx.lineTo(obs.x + obs.width + 3, top + 14);
    ctx.stroke();
  }

  // Subtle flickering spark dot
  const pulse = Math.sin(time * 14 + obs.sparkPhase);
  if (pulse > 0.25) {
    const sy = obs.variant === 2 ? top + 9 : top + 1;
    const sx = obs.variant === 2 ? obs.x + obs.width + 1 : cx + 3;
    ctx.fillStyle = '#ff235a';
    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSpider(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  runPhase: number,
  isGrounded: boolean,
  vy: number,
  crashed: boolean
): void {
  // Ground shadow
  const heightAboveGround = Math.max(0, GROUND_Y - (y + SPIDER_RADIUS));
  const shadowScale = Math.max(0.32, 1 - heightAboveGround / 140);
  ctx.save();
  ctx.fillStyle = 'rgba(15, 15, 15, 0.12)';
  ctx.beginPath();
  ctx.ellipse(x, GROUND_Y + 2, 17 * shadowScale, 3.5 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Squash & stretch on jump/fall
  let scaleX = 1;
  let scaleY = 1;
  if (!isGrounded && !crashed) {
    if (vy < -150) {
      scaleX = 0.92;
      scaleY = 1.1;
    } else if (vy > 200) {
      scaleX = 1.07;
      scaleY = 0.94;
    }
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scaleX, scaleY);

  // Subtle silk trail line while airborne
  if (!isGrounded && !crashed) {
    ctx.strokeStyle = 'rgba(15, 15, 15, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.lineTo(-28, 12);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw 8 animated spider legs (4 back/left-side, 4 front/right-side)
  ctx.strokeStyle = '#0f0f0f';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 4; i++) {
    const swing = crashed
      ? (i % 2 === 0 ? -0.4 : 0.4)
      : isGrounded
      ? Math.sin(runPhase + i * 1.45) * 6.5
      : (i - 1.5) * 3;
    const baseOffsetX = -10 + i * 6.5;

    // Back legs
    ctx.beginPath();
    ctx.moveTo(baseOffsetX, 0);
    ctx.lineTo(baseOffsetX - 5 + swing * 0.5, -11);
    ctx.lineTo(baseOffsetX - 9 + swing, 11);
    ctx.stroke();

    // Front legs slightly offset
    const frontSwing = crashed
      ? (i % 2 === 0 ? 0.5 : -0.5)
      : isGrounded
      ? Math.sin(runPhase + i * 1.45 + Math.PI) * 6.5
      : (i - 1.5) * 3.5;
    ctx.beginPath();
    ctx.moveTo(baseOffsetX + 2, 2);
    ctx.lineTo(baseOffsetX + 6 + frontSwing * 0.45, -7);
    ctx.lineTo(baseOffsetX + 10 + frontSwing, 13);
    ctx.stroke();
  }

  // Abdomen (rear slightly bigger circle)
  ctx.fillStyle = '#0f0f0f';
  ctx.beginPath();
  ctx.ellipse(-7, -1, 10, 8.5, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Cute head
  ctx.beginPath();
  ctx.arc(6, 0, 8.5, 0, Math.PI * 2);
  ctx.fill();

  // Tiny red-pink hourglass/dot accent on abdomen matching Buvaki brand
  ctx.fillStyle = '#ff235a';
  ctx.beginPath();
  ctx.arc(-9, -3, 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  if (crashed) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    // Left X eye
    ctx.beginPath();
    ctx.moveTo(4, -3.5);
    ctx.lineTo(8, 0.5);
    ctx.moveTo(8, -3.5);
    ctx.lineTo(4, 0.5);
    // Right X eye
    ctx.moveTo(9.5, -2.5);
    ctx.lineTo(12.5, 0.5);
    ctx.moveTo(12.5, -2.5);
    ctx.lineTo(9.5, 0.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(6, -2, 3.1, 0, Math.PI * 2);
    ctx.arc(11.3, -1.2, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f0f0f';
    ctx.beginPath();
    ctx.arc(7, -2, 1.35, 0, Math.PI * 2);
    ctx.arc(12.1, -1.2, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

interface OfflineSpiderGameProps {
  onOpenDownloads?: () => void;
  onRetry: () => void;
}

export const OfflineSpiderGame: React.FC<OfflineSpiderGameProps> = ({
  onOpenDownloads,
  onRetry,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [videosCollected, setVideosCollected] = useState(0);
  const [webCollected, setWebCollected] = useState(0);
  const [lifetimeStats, setLifetimeStats] = useState<LifetimeStats>(() =>
    readLifetimeStats()
  );
  const [muted, setMuted] = useState(false);

  const gameStateRef = useRef<GameState>('TITLE_MENU');
  const mutedRef = useRef(false);
  mutedRef.current = muted;

  const simRef = useRef({
    spiderY: GROUND_Y - SPIDER_RADIUS,
    vy: 0,
    isGrounded: true,
    jumpBufferTimer: 0,
    runPhase: 0,
    speed: BASE_SPEED,
    distance: 0,
    bonusScore: 0,
    videos: 0,
    web: 0,
    groundScroll: 0,
    nextObstacleIn: 1.0,
    nextPickupIn: 1.4,
    elapsed: 0,
    obstacles: [] as Obstacle[],
    pickups: [] as Pickup[],
    particles: [] as Particle[],
    labels: [] as FloatingLabel[],
    ceilingWebs: [
      { x: 140, size: 22, depth: 0.2 },
      { x: 420, size: 28, depth: 0.16 },
      { x: 670, size: 20, depth: 0.24 },
    ] as CeilingWeb[],
  });

  const resetSim = useCallback(() => {
    const s = simRef.current;
    s.spiderY = GROUND_Y - SPIDER_RADIUS;
    s.vy = 0;
    s.isGrounded = true;
    s.jumpBufferTimer = 0;
    s.runPhase = 0;
    s.speed = BASE_SPEED;
    s.distance = 0;
    s.bonusScore = 0;
    s.videos = 0;
    s.web = 0;
    s.groundScroll = 0;
    s.nextObstacleIn = 1.05;
    s.nextPickupIn = 1.15;
    s.obstacles = [];
    s.pickups = [];
    s.particles = [];
    s.labels = [];
    setScore(0);
    setVideosCollected(0);
    setWebCollected(0);
  }, []);

  const triggerJump = useCallback(() => {
    const s = simRef.current;
    if (gameStateRef.current !== 'PLAYING') {
      resetSim();
      gameStateRef.current = 'PLAYING';
      setGameState('PLAYING');
      s.vy = JUMP_VELOCITY;
      s.isGrounded = false;
      playTone(audioCtxRef, mutedRef.current, 260, 520, 0.1, 'triangle', 0.06);
      return;
    }

    if (s.isGrounded) {
      s.vy = JUMP_VELOCITY;
      s.isGrounded = false;
      s.jumpBufferTimer = 0;
      playTone(audioCtxRef, mutedRef.current, 260, 520, 0.1, 'triangle', 0.06);
    } else {
      s.jumpBufferTimer = 0.14;
    }
  }, [resetSim]);

  // Keyboard jump controls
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

  // Main animation & physics loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastTime = performance.now();

    const spawnBurst = (x: number, y: number, color: string, count: number) => {
      const s = simRef.current;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 65 + Math.random() * 115;
        s.particles.push({
          x,
          y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 35,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.2,
          color,
          size: 2.2 + Math.random() * 2,
        });
      }
    };

    const finishGame = () => {
      const s = simRef.current;
      gameStateRef.current = 'GAME_OVER';
      setGameState('GAME_OVER');
      const finalScore = Math.floor(s.distance * 0.1) + s.bonusScore;
      setScore(finalScore);
      setVideosCollected(s.videos);
      setWebCollected(s.web);
      playTone(audioCtxRef, mutedRef.current, 180, 68, 0.24, 'sawtooth', 0.08);
      spawnBurst(SPIDER_X + 6, s.spiderY, '#ff235a', 12);

      setLifetimeStats((prev) => {
        const next: LifetimeStats = {
          bestScore: Math.max(prev.bestScore, finalScore),
          totalVideos: prev.totalVideos + s.videos,
          totalWeb: prev.totalWeb + s.web,
        };
        writeLifetimeStats(next);
        return next;
      });
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = simRef.current;
      s.elapsed += dt;

      if (gameStateRef.current === 'PLAYING') {
        s.speed = Math.min(MAX_SPEED, s.speed + dt * 7.5);
        s.distance += s.speed * dt;
        s.groundScroll = (s.groundScroll + s.speed * dt) % 44;
        s.runPhase += dt * (11 + (s.speed - BASE_SPEED) * 0.025);

        // Physics
        if (s.jumpBufferTimer > 0) s.jumpBufferTimer -= dt;
        s.vy += GRAVITY * dt;
        s.spiderY += s.vy * dt;

        const floorY = GROUND_Y - SPIDER_RADIUS;
        if (s.spiderY >= floorY) {
          s.spiderY = floorY;
          s.vy = 0;
          s.isGrounded = true;
          if (s.jumpBufferTimer > 0) {
            s.vy = JUMP_VELOCITY;
            s.isGrounded = false;
            s.jumpBufferTimer = 0;
            playTone(audioCtxRef, mutedRef.current, 260, 520, 0.1, 'triangle', 0.06);
          }
        }

        // Ceiling webs parallax
        for (const w of s.ceilingWebs) {
          w.x -= s.speed * w.depth * dt;
          if (w.x < -60) w.x = LOGICAL_WIDTH + 40 + Math.random() * 140;
        }

        // Spawn broken cables
        s.nextObstacleIn -= dt;
        if (s.nextObstacleIn <= 0) {
          const variant = Math.floor(Math.random() * 3) as 0 | 1 | 2;
          const height =
            variant === 0 ? 34 + Math.random() * 14 : variant === 1 ? 42 + Math.random() * 12 : 28 + Math.random() * 8;
          const width = variant === 2 ? 36 : variant === 1 ? 26 : 18;
          s.obstacles.push({
            x: LOGICAL_WIDTH + 24,
            width,
            height,
            variant,
            sparkPhase: Math.random() * 6,
          });
          const minGap = Math.max(0.85, 1.55 - (s.speed - BASE_SPEED) / 500);
          s.nextObstacleIn = minGap + Math.random() * 0.65;
        }

        // Spawn floating valuables (videos & web)
        s.nextPickupIn -= dt;
        if (s.nextPickupIn <= 0) {
          const kind: 'video' | 'web' = Math.random() < 0.52 ? 'video' : 'web';
          const baseY = 82 + Math.random() * 54;
          s.pickups.push({
            x: LOGICAL_WIDTH + 40,
            y: baseY,
            baseY,
            kind,
            phase: Math.random() * Math.PI * 2,
            collected: false,
          });
          s.nextPickupIn = 1.45 + Math.random() * 1.15;
        }

        // Move & collide obstacles
        const spiderLeft = SPIDER_X - 11;
        const spiderRight = SPIDER_X + 11;
        const spiderBottom = s.spiderY + SPIDER_RADIUS - 3;

        for (const obs of s.obstacles) {
          obs.x -= s.speed * dt;
          const obsLeft = obs.x + 3;
          const obsRight = obs.x + obs.width - 3;
          const obsTop = GROUND_Y - obs.height + 5;
          if (
            spiderRight > obsLeft &&
            spiderLeft < obsRight &&
            spiderBottom > obsTop
          ) {
            finishGame();
            break;
          }
        }
        s.obstacles = s.obstacles.filter((o) => o.x + o.width > -40);

        // Move & collect pickups
        for (const p of s.pickups) {
          p.x -= s.speed * dt;
          p.y = p.baseY + Math.sin(s.elapsed * 4.2 + p.phase) * 5;
          if (!p.collected) {
            const dx = SPIDER_X - p.x;
            const dy = s.spiderY - p.y;
            if (dx * dx + dy * dy < 30 * 30) {
              p.collected = true;
              if (p.kind === 'video') {
                s.videos += 1;
                s.bonusScore += 25;
                setVideosCollected(s.videos);
                spawnBurst(p.x, p.y, '#ff235a', 8);
                s.labels.push({
                  x: p.x,
                  y: p.y - 10,
                  text: '+25',
                  color: '#ff235a',
                  life: 0,
                  maxLife: 0.65,
                });
                playTone(audioCtxRef, mutedRef.current, 520, 880, 0.12, 'sine', 0.08);
              } else {
                s.web += 1;
                s.bonusScore += 15;
                setWebCollected(s.web);
                spawnBurst(p.x, p.y, '#525252', 7);
                s.labels.push({
                  x: p.x,
                  y: p.y - 10,
                  text: '+15',
                  color: '#0f0f0f',
                  life: 0,
                  maxLife: 0.65,
                });
                playTone(audioCtxRef, mutedRef.current, 660, 1020, 0.09, 'triangle', 0.06);
              }
            }
          }
        }
        s.pickups = s.pickups.filter((p) => !p.collected && p.x > -40);

        const nextScore = Math.floor(s.distance * 0.1) + s.bonusScore;
        setScore(nextScore);
      } else if (gameStateRef.current === 'TITLE_MENU') {
        s.runPhase += dt * 4.5;
      }

      // Particles & floating score labels
      for (const pt of s.particles) {
        pt.life += dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 320 * dt;
      }
      s.particles = s.particles.filter((pt) => pt.life < pt.maxLife);

      for (const lb of s.labels) {
        lb.life += dt;
        lb.y -= 36 * dt;
      }
      s.labels = s.labels.filter((lb) => lb.life < lb.maxLife);

      // Render crisp Buvaki canvas
      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      // Subtle background ceiling webs
      for (const w of s.ceilingWebs) {
        ctx.save();
        ctx.strokeStyle = 'rgba(15, 15, 15, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w.x, 0);
        ctx.lineTo(w.x, 22);
        ctx.stroke();
        drawMiniWeb(ctx, w.x, 22 + w.size * 0.5, w.size * 0.5, 'rgba(15, 15, 15, 0.09)', 1);
        ctx.restore();
      }

      // Ground hairline & scrolling ticks
      ctx.strokeStyle = 'rgba(15, 15, 15, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      ctx.lineTo(LOGICAL_WIDTH, GROUND_Y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(15, 15, 15, 0.14)';
      ctx.lineWidth = 1.5;
      for (let gx = -s.groundScroll; gx < LOGICAL_WIDTH; gx += 44) {
        ctx.beginPath();
        ctx.moveTo(gx, GROUND_Y + 9);
        ctx.lineTo(gx + 10, GROUND_Y + 9);
        ctx.moveTo(gx + 22, GROUND_Y + 15);
        ctx.lineTo(gx + 26, GROUND_Y + 15);
        ctx.stroke();
      }

      // Pickups
      for (const p of s.pickups) {
        if (p.kind === 'video') {
          drawVideoPickup(ctx, p.x, p.y);
        } else {
          drawMiniWeb(ctx, p.x, p.y, 12, '#0f0f0f', 1.45);
        }
      }

      // Broken cables
      for (const obs of s.obstacles) {
        drawBrokenCable(ctx, obs, s.elapsed);
      }

      // Spider
      drawSpider(
        ctx,
        SPIDER_X,
        s.spiderY,
        s.runPhase,
        s.isGrounded,
        s.vy,
        gameStateRef.current === 'GAME_OVER'
      );

      // Burst particles
      for (const pt of s.particles) {
        const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating pickup labels
      ctx.save();
      ctx.font = '700 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      for (const lb of s.labels) {
        const alpha = Math.max(0, 1 - lb.life / lb.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = lb.color;
        ctx.fillText(lb.text, lb.x, lb.y);
      }
      ctx.restore();

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="w-full max-w-3xl mx-auto py-8 sm:py-10 flex flex-col items-center">
      {/* Falling Spider Illustration */}
      <div className="w-56 sm:w-64 aspect-[4/3] flex items-center justify-center mb-1">
        {!heroImgFailed ? (
          <img
            src={spiderFallImg}
            alt="Spider falling from a broken web"
            onError={() => setHeroImgFailed(true)}
            className="w-full h-full object-contain mix-blend-multiply select-none pointer-events-none"
          />
        ) : (
          <svg
            viewBox="0 0 120 90"
            className="w-40 h-32 text-[#0f0f0f]"
            aria-hidden="true"
          >
            <line x1="60" y1="0" x2="60" y2="26" stroke="#999" strokeWidth="2" />
            <circle cx="60" cy="56" r="14" fill="currentColor" />
            <circle cx="55" cy="53" r="3" fill="#fff" />
            <circle cx="65" cy="53" r="3" fill="#fff" />
            <circle cx="56" cy="53" r="1.2" fill="#0f0f0f" />
            <circle cx="66" cy="53" r="1.2" fill="#0f0f0f" />
          </svg>
        )}
      </div>

      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0f0f0f] text-center">
        You are offline
      </h1>
      <p className="mt-1.5 text-sm text-[#606060] text-center max-w-md leading-relaxed">
        No internet connection right now. Jump over broken cables and grab videos and web while you wait—or open your saved downloads.
      </p>

      {/* Primary Offline Actions */}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {onOpenDownloads && (
          <button
            type="button"
            onClick={onOpenDownloads}
            className="h-10 px-5 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <HardDriveDownload className="w-4 h-4" />
            <span>Open Downloads</span>
          </button>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="h-10 px-5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Retry</span>
        </button>
      </div>

      {/* Quiet Unboxed HUD Bar */}
      <div className="mt-8 w-full flex flex-wrap items-center justify-between gap-3 px-1 pb-2 text-xs text-[#606060] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-semibold text-[#0f0f0f]">Score {score}</span>
          <span aria-hidden="true">·</span>
          <span>Best {lifetimeStats.bestScore}</span>
          <span aria-hidden="true">·</span>
          <span>
            Videos <strong className="text-[#ff235a] font-semibold">{videosCollected}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Web <strong className="text-[#0f0f0f] font-semibold">{webCollected}</strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-[#888888]">
            Total collected: {lifetimeStats.totalVideos} videos · {lifetimeStats.totalWeb} web
          </span>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute game sound' : 'Mute game sound'}
            className="p-1.5 rounded-[8px] hover:bg-[#f2f2f2] text-[#0f0f0f] transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2D Spider Cable-Runner Canvas */}
      <div className="relative w-full rounded-[14px] overflow-hidden border border-[#0f0f0f]/10 bg-[#fafafa] select-none touch-manipulation">
        <canvas
          ref={canvasRef}
          onPointerDown={triggerJump}
          role="application"
          aria-label="Offline spider jumping game. Press Space, Up Arrow, or tap to jump over broken cables and collect videos and web."
          className="block w-full h-auto cursor-pointer"
        />

        {gameState === 'TITLE_MENU' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#fafafa]/70 backdrop-blur-[1px] px-4 text-center">
            <button
              type="button"
              onClick={triggerJump}
              className="h-10 px-5 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors shadow-sm"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>Play</span>
            </button>
            <p className="mt-2.5 text-xs text-[#606060]">
              Press Space, ↑, or tap to jump
            </p>
          </div>
        )}

        {gameState === 'GAME_OVER' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#fafafa]/85 backdrop-blur-[1px] px-4 text-center">
            <p className="text-base font-bold text-[#0f0f0f]">Zapped by a cable</p>
            <p className="mt-1 text-xs text-[#606060] tabular-nums">
              Score {score} · Videos +{videosCollected} · Web +{webCollected}
            </p>
            <button
              type="button"
              onClick={triggerJump}
              className="mt-4 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Play again</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
