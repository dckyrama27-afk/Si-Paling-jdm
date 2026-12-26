import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flame,
  Gamepad2,
  PanelRightClose,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { ShowroomEngine } from './configurator/engine';
import {
  BANNER_PARTS,
  BODY_KIT_PARTS,
  CAMERA_PRESETS,
  CAR_CATALOG,
  EXHAUST_PARTS,
  HOOD_PARTS,
  QUICK_COLORS,
  RC_ARENAS,
  RC_CAMERAS,
  RIM_PARTS,
  ROOF_SPOILER_PARTS,
  WHEEL_COLORS,
  WING_PARTS,
  type AppMode,
  type BannerId,
  type BodyKitId,
  type BuildConfig,
  type CameraPresetId,
  type CarId,
  type DriveTelemetry,
  type ExhaustId,
  type HoodId,
  type RcArenaId,
  type RcCameraId,
  type RimId,
  type RoofSpoilerId,
  type StatDelta,
  type TransmissionMode,
  type WingId,
} from './configurator/types';

type DrawerTab = 'kit' | 'rim' | 'paint' | 'fit';

const INITIAL_CAR = CAR_CATALOG[0]; // Nissan Silvia S15

const INITIAL_BUILD: BuildConfig = {
  carId: INITIAL_CAR.id,
  color: '#f0f0f0',
  bodyKit: 'stock',
  hood: 'stock',
  roofSpoiler: 'none',
  rimDesign: 'stock',
  wheelColor: '#8c6a43',
  wing: 'stock',
  exhaust: 'blast',
  banner: 'frgarage',
  rideHeightMm: 0,
  camberDeg: 0,
  wheelOffsetMm: 0,
};

const INITIAL_TELEMETRY: DriveTelemetry = {
  speedKmh: 0,
  rpm: 950,
  gear: 1,
  transmission: 'AT',
  redline: false,
  limiterActive: false,
  drifting: false,
  slipDeg: 0,
  arena: 'indoor',
  rcCamera: 'stand',
  gyroEnabled: true,
  driftScore: 0,
  liveDriftPoints: 0,
  comboMultiplier: 1,
  inClippingZone: false,
  lap: 1,
  lapTimeMs: 0,
  bestLapMs: null,
  pitActive: false,
};

function clampStat(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function formatGear(g: number): string {
  if (g === -1) return 'R';
  if (g === 0) return 'N';
  return String(g);
}

function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--';
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const tenth = Math.floor((ms % 1000) / 100);
  return `${min}:${String(sec).padStart(2, '0')}.${tenth}`;
}

const RPM_SEGMENTS = 18;

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ShowroomEngine | null>(null);

  const [mode, setMode] = useState<AppMode>('garage');
  const [transmission, setTransmission] = useState<TransmissionMode>('AT');
  const [build, setBuild] = useState<BuildConfig>(INITIAL_BUILD);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('kit');
  const [panelOpen, setPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 768 : true
  );
  const [activeCamera, setActiveCamera] = useState<CameraPresetId>('hero');
  const [autoShowcase, setAutoShowcase] = useState(false);
  const [muted, setMuted] = useState(false);
  const [revving, setRevving] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [telemetry, setTelemetry] = useState<DriveTelemetry>(INITIAL_TELEMETRY);
  const [showTouchPad, setShowTouchPad] = useState(() => {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    return coarse || window.innerWidth <= 1024;
  });
  const [pressedTouch, setPressedTouch] = useState<Record<string, boolean>>({});
  const touchPointersRef = useRef<Record<string, Set<number>>>({
    throttle: new Set(),
    brake: new Set(),
    left: new Set(),
    right: new Set(),
    handbrake: new Set(),
  });

  const [modelLoading, setModelLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new ShowroomEngine(el, INITIAL_BUILD, {
      onLoadProgress: (pct) => setLoadProgress(pct),
      onLoadComplete: () => {
        setLoadProgress(100);
        setModelLoading(false);
      },
      onLoadError: (msg) => {
        setLoadError(msg);
        setModelLoading(false);
      },
      onShowcaseCancel: () => setAutoShowcase(false),
      onRevStateChange: (r) => setRevving(r),
      onTelemetry: (t) => setTelemetry(t),
      onContextLost: (lost) => setContextLost(lost),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.applyBuild(build);
  }, [build]);

  useEffect(() => {
    engineRef.current?.setMirrorElement(mode === 'drive' ? mirrorRef.current : null);
  }, [mode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const mqNarrow = window.matchMedia('(max-width: 1024px)');
    const syncTouch = () => {
      if (mqCoarse.matches || mqNarrow.matches) {
        setShowTouchPad(true);
      }
    };
    mqCoarse.addEventListener?.('change', syncTouch);
    mqNarrow.addEventListener?.('change', syncTouch);
    return () => {
      mqCoarse.removeEventListener?.('change', syncTouch);
      mqNarrow.removeEventListener?.('change', syncTouch);
    };
  }, []);

  const currentCar = useMemo(
    () => CAR_CATALOG.find((c) => c.id === build.carId) || CAR_CATALOG[0],
    [build.carId]
  );

  const totalStats: StatDelta = useMemo(() => {
    const body = BODY_KIT_PARTS.find((p) => p.id === build.bodyKit)?.delta;
    const hood = HOOD_PARTS.find((p) => p.id === build.hood)?.delta;
    const roof = ROOF_SPOILER_PARTS.find((p) => p.id === build.roofSpoiler)?.delta;
    const rim = RIM_PARTS.find((p) => p.id === build.rimDesign)?.delta;
    const wing = WING_PARTS.find((p) => p.id === build.wing)?.delta;
    const ex = EXHAUST_PARTS.find((p) => p.id === build.exhaust)?.delta;
    const bn = BANNER_PARTS.find((p) => p.id === build.banner)?.delta;
    const all = [body, hood, roof, rim, wing, ex, bn];

    let p = currentCar.baseStats.power;
    let a = currentCar.baseStats.angle;
    let g = currentCar.baseStats.grip;
    let s = currentCar.baseStats.style;

    for (const d of all) {
      if (!d) continue;
      p += d.power;
      a += d.angle;
      g += d.grip;
      s += d.style;
    }

    s += Math.round(Math.abs(build.camberDeg) * 0.45);
    a += Math.round(Math.min(Math.abs(build.camberDeg), 10) * 0.35);
    g += Math.round(Math.max(0, -build.rideHeightMm) / 14);
    s += Math.round(Math.max(0, build.wheelOffsetMm) / 8);

    return {
      power: clampStat(p),
      angle: clampStat(a),
      grip: clampStat(g),
      style: clampStat(s),
    };
  }, [currentCar, build]);

  const clearAllTouchPointers = () => {
    const map = touchPointersRef.current;
    for (const k of Object.keys(map)) {
      map[k].clear();
    }
    setPressedTouch({});
    engineRef.current?.setTouchInput({
      throttle: false,
      brake: false,
      left: false,
      right: false,
      handbrake: false,
    });
  };

  const handleToggleMode = (next: AppMode) => {
    clearAllTouchPointers();
    setMode(next);
    engineRef.current?.setTransmissionMode(transmission);
    engineRef.current?.setMode(next);
  };

  const handleToggleTransmission = () => {
    const next: TransmissionMode = transmission === 'AT' ? 'MT' : 'AT';
    setTransmission(next);
    engineRef.current?.setTransmissionMode(next);
  };

  const handleCameraPreset = (presetId: CameraPresetId) => {
    setActiveCamera(presetId);
    setAutoShowcase(false);
    engineRef.current?.setCameraPreset(presetId);
  };

  const handleToggleShowcase = () => {
    const next = !autoShowcase;
    setAutoShowcase(next);
    engineRef.current?.setAutoShowcase(next);
  };

  const handleResetFitment = () => {
    setBuild((prev) => ({
      ...prev,
      rideHeightMm: 0,
      camberDeg: 0,
      wheelOffsetMm: 0,
    }));
  };

  const handleSelectProfile = (carId: CarId) => {
    setBuild((prev) => ({ ...prev, carId }));
  };

  const touchBind = (key: 'throttle' | 'brake' | 'left' | 'right' | 'handbrake') => {
    const releasePointer = (pointerId: number) => {
      const set = touchPointersRef.current[key];
      if (!set.has(pointerId)) return;
      set.delete(pointerId);
      if (set.size === 0) {
        engineRef.current?.setTouchInput({ [key]: false });
        setPressedTouch((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
      }
    };

    return {
      'data-pressed': pressedTouch[key] ? 'true' : 'false',
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unsupported
        }
        const set = touchPointersRef.current[key];
        set.add(e.pointerId);
        engineRef.current?.setTouchInput({ [key]: true });
        setPressedTouch((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
        releasePointer(e.pointerId);
      },
      onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
        releasePointer(e.pointerId);
      },
      onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
        releasePointer(e.pointerId);
      },
      onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
      },
    };
  };

  const activeRpmSegs = Math.round(((telemetry.rpm - 500) / 7500) * RPM_SEGMENTS);

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#cfd4da] text-[#f4f6f8] select-none"
      onPointerDown={() => engineRef.current?.unlockAudio()}
    >
      {/* Full-Viewport WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full z-0" />

      {/* Loading Screen */}
      {modelLoading && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#cfd4da]/90">
          <div className="comic-panel rounded-md px-6 py-5 w-[264px] text-center space-y-3">
            <h2 className="font-display text-[22px] font-extrabold tracking-[0.06em] uppercase text-white">
              SI PALING <span className="text-[#6ee08e]">JDM</span>
            </h2>
            <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#c7cdd4]">
              Memuat Silvia S15...
            </p>
            <div className="h-3 w-full rounded-sm bg-[#0e1014] border-2 border-[#0e1014] overflow-hidden">
              <div
                className="h-full bg-[#6ee08e] transition-all duration-150"
                style={{ width: `${Math.max(8, loadProgress)}%` }}
              />
            </div>
            <p className="text-[11px] font-bold tabular-nums text-[#6ee08e]">
              {loadProgress}%
            </p>
          </div>
        </div>
      )}

      {/* Load Error */}
      {!modelLoading && loadError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#151920]/85">
          <div className="comic-panel rounded-md px-6 py-4 text-center max-w-xs">
            <p className="font-display text-lg font-bold uppercase text-[#ff8b94]">
              Gagal Memuat Model
            </p>
            <p className="mt-1 text-xs text-[#d6dce4]">{loadError}</p>
          </div>
        </div>
      )}

      {/* WebGL Context Lost */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#151920]/85">
          <div className="comic-panel rounded-md px-6 py-4 text-center max-w-xs">
            <p className="font-display text-lg font-bold uppercase text-white">
              Koneksi Grafis Terputus
            </p>
            <p className="mt-1 text-xs text-[#aeb5be]">Memulihkan tampilan 3D...</p>
          </div>
        </div>
      )}

      {/* ==================== GARAGE MODE UI ==================== */}
      {mode === 'garage' && (
        <>
          {/* Responsive Top Bar (zero overlap on mobile 360px–430px) */}
          <div
            className={`safe-top safe-x pointer-events-none absolute top-0 left-0 z-30 flex items-start justify-between gap-2 transition-all duration-200 ${
              panelOpen ? 'right-0 md:right-[288px]' : 'right-0'
            }`}
          >
            {/* Brand + Car Badge */}
            <header className="flex flex-col items-start gap-1 min-w-0 shrink">
              <div className="comic-panel rounded px-2.5 md:px-3 py-1.5 flex items-baseline gap-1.5 whitespace-nowrap">
                <h1 className="font-display text-[15px] md:text-[23px] font-extrabold leading-none tracking-[0.05em] uppercase text-white">
                  SI PALING <span className="text-[#6ee08e]">JDM</span>
                </h1>
                <span className="hidden md:inline text-[9px] font-bold tracking-[0.14em] uppercase text-[#b8c0ca]">
                  TOON SPEC
                </span>
              </div>
              <div className="hidden md:block comic-panel-light rounded px-2.5 py-1">
                <p className="font-display text-[15px] font-extrabold leading-none tracking-[0.04em] uppercase text-[#111317]">
                  NISSAN SILVIA <span className="text-[#1f7d3d]">S15</span>
                </p>
              </div>
              <p className="md:hidden px-1.5 py-0.5 rounded bg-[#f6f7f9]/95 border border-[#0e1014] font-display text-[10px] font-extrabold leading-none tracking-[0.04em] uppercase text-[#111317]">
                SILVIA <span className="text-[#1f7d3d]">S15</span>
              </p>
            </header>

            {/* Right Action Bar */}
            <div className="pointer-events-auto flex items-center gap-1 md:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleToggleMode('drive')}
                disabled={modelLoading}
                className="comic-btn rounded h-[36px] md:h-[32px] px-2.5 md:px-3 bg-[#ff7f32] hover:bg-[#ff944d] text-[#111317] flex items-center gap-1 text-[10.5px] md:text-[11px] font-extrabold tracking-[0.06em] uppercase cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Masuk ke RC Car Arena (Skala 3:10)"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="hidden md:inline">RC Arena</span>
                <span className="md:hidden">RC</span>
              </button>

              <button
                type="button"
                onClick={handleToggleTransmission}
                className="comic-btn comic-panel rounded h-[36px] md:h-[32px] px-2 text-[10px] font-extrabold tracking-[0.06em] text-[#6ee08e] cursor-pointer whitespace-nowrap"
                title="Mode transmisi Test Drive (MATIC / MANUAL)"
              >
                {transmission}
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.triggerRev()}
                className={`comic-btn rounded w-[36px] h-[36px] md:w-8 md:h-[32px] flex items-center justify-center cursor-pointer ${
                  revving
                    ? 'bg-[#ff7f32] text-[#111317]'
                    : 'bg-[#6ee08e] text-[#111317] hover:bg-[#82e89f]'
                }`}
                title="Gas / Rev Engine"
                aria-label="Rev Engine"
              >
                <Flame className="w-4 h-4 md:w-3.5 md:h-3.5 stroke-[2.5]" />
              </button>

              <button
                type="button"
                onClick={() => setMuted(engineRef.current?.toggleMute() ?? !muted)}
                className="comic-btn comic-panel rounded w-[36px] h-[36px] md:w-8 md:h-[32px] flex items-center justify-center text-white cursor-pointer"
                title={muted ? 'Aktifkan suara' : 'Bisukan suara'}
                aria-label={muted ? 'Aktifkan suara' : 'Bisukan suara'}
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 md:w-3.5 md:h-3.5" />
                ) : (
                  <Volume2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                className="comic-btn comic-panel rounded h-[36px] md:h-[32px] px-2 md:px-2.5 flex items-center gap-1 text-[10px] font-bold tracking-[0.06em] uppercase text-white cursor-pointer"
                title={panelOpen ? 'Tutup panel' : 'Buka panel modifikasi'}
                aria-label={panelOpen ? 'Tutup panel' : 'Buka panel modifikasi'}
              >
                {panelOpen ? (
                  <PanelRightClose className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#6ee08e]" />
                ) : (
                  <>
                    <SlidersHorizontal className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#6ee08e]" />
                    <span className="hidden md:inline">Mod</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Ultra-Compact Bottom Camera Preset Bar (hidden on <=768px while bottom sheet is open) */}
          <nav
            aria-label="Sudut kamera"
            className={`safe-bottom absolute bottom-0 left-1/2 z-20 -translate-x-1/2 transition-all duration-200 max-w-[calc(100vw-1.25rem)] ${
              panelOpen ? 'hidden md:block md:-translate-x-[calc(50%+144px)]' : 'block'
            }`}
          >
            <div className="comic-panel rounded flex items-center gap-0.5 px-1 py-1 overflow-x-auto">
              {CAMERA_PRESETS.map((preset) => {
                const active = activeCamera === preset.id && !autoShowcase;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleCameraPreset(preset.id)}
                    className={`rounded px-2 md:px-2.5 py-1.5 md:py-1 text-[9.5px] md:text-[10px] font-bold tracking-[0.06em] uppercase border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#6ee08e] text-[#111317] border-[#0e1014]'
                        : 'bg-transparent text-[#dce1e7] border-transparent hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <span className="w-[1.5px] h-4 bg-white/15 mx-0.5 shrink-0" />
              <button
                type="button"
                onClick={handleToggleShowcase}
                className={`rounded px-2 py-1.5 md:py-1 text-[10px] font-bold uppercase border transition-colors cursor-pointer flex items-center gap-1 shrink-0 ${
                  autoShowcase
                    ? 'bg-[#6ee08e] text-[#111317] border-[#0e1014]'
                    : 'bg-transparent text-[#dce1e7] border-transparent hover:bg-white/10'
                }`}
                title="Putar kamera otomatis"
                aria-label="Putar kamera otomatis"
              >
                <RotateCw className="w-3.5 h-3.5 md:w-3 md:h-3" />
              </button>
            </div>
          </nav>

          {/* Responsive 4-Tab Drawer: Compact Bottom Sheet (<=768px), Right Sidebar (>768px) */}
          {panelOpen && (
            <aside className="comic-panel safe-bottom absolute z-30 bottom-0 left-0 right-0 max-h-[41dvh] rounded-t-xl border-x-0 border-b-0 shadow-[0_-4px_0_#0e1014] md:top-0 md:left-auto md:max-h-none md:w-[288px] md:rounded-none md:border-y-0 md:border-r-0 md:border-l-2 md:pb-0 md:shadow-[-4px_0_0_#0e1014] flex flex-col">
              {/* Mobile grab affordance */}
              <div className="md:hidden pt-1.5 pb-0.5 bg-[#101319] rounded-t-xl flex justify-center shrink-0">
                <div className="w-10 h-1 rounded-full bg-white/25" />
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 md:py-2.5 border-b-2 border-[#0e1014] bg-[#101319] shrink-0">
                <div>
                  <h2 className="font-display text-[15px] md:text-[16px] font-extrabold tracking-[0.08em] uppercase text-white leading-tight">
                    Bengkel &amp; Modifikasi
                  </h2>
                  <p className="text-[9px] font-bold tracking-[0.12em] uppercase text-[#6ee08e]">
                    {currentCar.name} {currentCar.code}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPanelOpen(false)}
                  className="md:hidden rounded w-8 h-8 flex items-center justify-center bg-[#1f2530] border-2 border-[#0e1014] text-[#dce1e7] active:bg-[#6ee08e] active:text-[#111317] cursor-pointer"
                  aria-label="Minimize panel"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>

              {/* Clean 4-Tab Switcher */}
              <div className="grid grid-cols-4 gap-1 px-3 py-2 border-b-2 border-[#0e1014] bg-[#141821] shrink-0">
                {(
                  [
                    { id: 'kit', label: 'Kit' },
                    { id: 'rim', label: 'Velg' },
                    { id: 'paint', label: 'Cat' },
                    { id: 'fit', label: 'Fitment' },
                  ] as Array<{ id: DrawerTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id)}
                    className={`py-1.5 rounded-sm text-[10px] font-extrabold uppercase tracking-[0.06em] border-2 transition-colors cursor-pointer ${
                      drawerTab === t.id
                        ? 'bg-[#6ee08e] text-[#111317] border-[#0e1014]'
                        : 'bg-[#1f2530] text-[#c8cfd8] border-[#0e1014] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab Body */}
              <div className="fr-scroll flex-1 overflow-y-auto px-3 py-3 space-y-3.5">
                {drawerTab === 'kit' && (
                  <>
                    <section className="space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Bodykit
                      </span>
                      {BODY_KIT_PARTS.map((kit) => {
                        const active = build.bodyKit === kit.id;
                        return (
                          <button
                            key={kit.id}
                            type="button"
                            onClick={() =>
                              setBuild((prev) => ({ ...prev, bodyKit: kit.id as BodyKitId }))
                            }
                            className={`w-full text-left flex items-center justify-between rounded px-2.5 py-2 border-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#233229] text-white border-[#6ee08e]'
                                : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                            }`}
                          >
                            <span className="text-[11px] font-bold">{kit.shortLabel}</span>
                            <span className="text-[9px] font-extrabold text-[#6ee08e]">
                              {kit.id === 'stock' ? 'OEM' : `+${kit.delta.style}`}
                            </span>
                          </button>
                        );
                      })}
                    </section>

                    <section className="pt-2.5 border-t comic-divider space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Wing &amp; Spoiler
                      </span>
                      {WING_PARTS.map((w) => {
                        const active = build.wing === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              setBuild((prev) => ({ ...prev, wing: w.id as WingId }))
                            }
                            className={`w-full text-left flex items-center justify-between rounded px-2.5 py-2 border-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#233229] text-white border-[#6ee08e]'
                                : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                            }`}
                          >
                            <span className="text-[11px] font-bold">{w.shortLabel}</span>
                            <span className="text-[9px] font-extrabold text-[#6ee08e]">
                              {w.delta.grip > 0 ? `GRP +${w.delta.grip}` : 'CLEAN'}
                            </span>
                          </button>
                        );
                      })}
                    </section>

                    <section className="pt-2.5 border-t comic-divider space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Kap Mesin (Hood)
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {HOOD_PARTS.map((h) => {
                          const active = build.hood === h.id;
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() =>
                                setBuild((prev) => ({ ...prev, hood: h.id as HoodId }))
                              }
                              className={`rounded px-1.5 py-2 text-[9.5px] font-bold border-2 transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#233229] text-white border-[#6ee08e]'
                                  : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                              }`}
                            >
                              {h.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="pt-2.5 border-t comic-divider space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Roof Spoiler
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {ROOF_SPOILER_PARTS.map((rs) => {
                          const active = build.roofSpoiler === rs.id;
                          return (
                            <button
                              key={rs.id}
                              type="button"
                              onClick={() =>
                                setBuild((prev) => ({
                                  ...prev,
                                  roofSpoiler: rs.id as RoofSpoilerId,
                                }))
                              }
                              className={`rounded px-2 py-1.5 text-[10px] font-bold border-2 transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#233229] text-white border-[#6ee08e]'
                                  : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                              }`}
                            >
                              {rs.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="pt-2.5 border-t comic-divider space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Knalpot
                      </span>
                      {EXHAUST_PARTS.map((ex) => {
                        const active = build.exhaust === ex.id;
                        return (
                          <button
                            key={ex.id}
                            type="button"
                            onClick={() =>
                              setBuild((prev) => ({ ...prev, exhaust: ex.id as ExhaustId }))
                            }
                            className={`w-full text-left flex items-center justify-between rounded px-2.5 py-1.5 border-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#233229] text-white border-[#6ee08e]'
                                : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                            }`}
                          >
                            <span className="text-[11px] font-bold">{ex.shortLabel}</span>
                            <span className="text-[9px] font-extrabold text-[#6ee08e]">
                              {ex.id === 'stock' ? 'STD' : `PWR +${ex.delta.power}`}
                            </span>
                          </button>
                        );
                      })}
                    </section>

                    <p className="pt-2 border-t comic-divider text-[9px] leading-snug text-[#8f98a6]">
                      Mod: Cat, Kit, Kap, Atap, Wing, Velg, Knalpot · Tetap: Lampu, Ban, Kabin, Kaca
                    </p>
                  </>
                )}

                {drawerTab === 'rim' && (
                  <>
                    <section className="space-y-1.5">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Desain Velg
                      </span>
                      {RIM_PARTS.map((rim) => {
                        const active = build.rimDesign === rim.id;
                        return (
                          <button
                            key={rim.id}
                            type="button"
                            onClick={() =>
                              setBuild((prev) => ({ ...prev, rimDesign: rim.id as RimId }))
                            }
                            className={`w-full text-left rounded px-2.5 py-2 border-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#233229] text-white border-[#6ee08e]'
                                : 'bg-[#1e242e] text-[#d6dce4] border-[#0e1014] hover:bg-[#272e3a]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] font-bold">{rim.shortLabel}</span>
                              <span className="text-[9px] font-extrabold text-[#6ee08e]">
                                {rim.id === 'stock' ? 'OEM' : `STY +${rim.delta.style}`}
                              </span>
                            </div>
                            <p className="text-[9.5px] text-[#9ea6b2] mt-0.5 leading-snug">
                              {rim.description}
                            </p>
                          </button>
                        );
                      })}
                    </section>

                    <section className="pt-2.5 border-t comic-divider">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                          Warna Velg
                        </span>
                        <span className="text-[10px] font-bold text-[#6ee08e]">
                          {WHEEL_COLORS.find((w) => w.hex === build.wheelColor)?.name ?? 'Custom'}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {WHEEL_COLORS.map((wc) => {
                          const active = wc.hex.toLowerCase() === build.wheelColor.toLowerCase();
                          return (
                            <button
                              key={wc.name}
                              type="button"
                              onClick={() => setBuild((prev) => ({ ...prev, wheelColor: wc.hex }))}
                              className={`flex flex-col items-center gap-1 rounded py-1.5 px-1 border-2 cursor-pointer ${
                                active
                                  ? 'bg-[#233229] border-[#6ee08e] text-white'
                                  : 'bg-[#1a2029] border-[#0e1014] text-[#c8cfd8] hover:bg-[#242c38]'
                              }`}
                            >
                              <span
                                className="w-4 h-4 rounded-full border-2 border-[#0e1014]"
                                style={{ backgroundColor: wc.hex }}
                              />
                              <span className="text-[8.5px] font-bold">{wc.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </>
                )}

                {drawerTab === 'paint' && (
                  <>
                    <section>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                          Cat Bodi Bebas
                        </span>
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#6ee08e] cursor-pointer">
                          <span>Custom</span>
                          <input
                            type="color"
                            value={build.color}
                            onChange={(e) => setBuild((prev) => ({ ...prev, color: e.target.value }))}
                            className="w-6 h-5 rounded border-2 border-[#0e1014] bg-transparent cursor-pointer p-0"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {QUICK_COLORS.map((sw) => {
                          const active = sw.hex.toLowerCase() === build.color.toLowerCase();
                          return (
                            <button
                              key={sw.hex}
                              type="button"
                              onClick={() => setBuild((prev) => ({ ...prev, color: sw.hex }))}
                              title={sw.name}
                              className={`h-8 rounded-sm border-2 transition-transform cursor-pointer ${
                                active
                                  ? 'border-[#6ee08e] scale-105'
                                  : 'border-[#0e1014] hover:scale-105'
                              }`}
                              style={{ backgroundColor: sw.hex }}
                            />
                          );
                        })}
                      </div>
                    </section>

                    <section className="pt-2.5 border-t comic-divider">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2] mb-1.5">
                        Stiker Kaca Depan
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {BANNER_PARTS.map((bn) => {
                          const active = build.banner === bn.id;
                          return (
                            <button
                              key={bn.id}
                              type="button"
                              onClick={() =>
                                setBuild((prev) => ({ ...prev, banner: bn.id as BannerId }))
                              }
                              className={`rounded px-1.5 py-2 text-[9.5px] font-bold border-2 cursor-pointer ${
                                active
                                  ? 'bg-[#6ee08e] text-[#111317] border-[#0e1014]'
                                  : 'bg-[#1f2530] text-[#cfd6df] border-[#0e1014] hover:text-white'
                              }`}
                            >
                              {bn.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="pt-2.5 border-t comic-divider">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2] mb-1.5">
                        Karakter Suara Mesin
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {CAR_CATALOG.map((car) => {
                          const selected = car.id === build.carId;
                          return (
                            <button
                              key={car.id}
                              type="button"
                              onClick={() => handleSelectProfile(car.id)}
                              className={`text-left rounded px-2.5 py-1.5 border-2 cursor-pointer ${
                                selected
                                  ? 'bg-[#6ee08e] text-[#111317] border-[#0e1014]'
                                  : 'bg-[#1f2530] text-white border-[#0e1014] hover:bg-[#272f3d]'
                              }`}
                            >
                              <span className="block font-display text-[13px] font-extrabold">
                                {car.code}
                              </span>
                              <span
                                className={`block text-[9px] font-semibold truncate ${
                                  selected ? 'text-[#1c2820]' : 'text-[#aeb6c2]'
                                }`}
                              >
                                {car.engineCode}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </>
                )}

                {drawerTab === 'fit' && (
                  <>
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                          Fitment Roda
                        </span>
                        <button
                          type="button"
                          onClick={handleResetFitment}
                          className="text-[10px] font-bold uppercase text-[#6ee08e] hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-semibold mb-1">
                          <span>Ride Height</span>
                          <span className="tabular-nums text-[#6ee08e]">
                            {build.rideHeightMm > 0 ? `+${build.rideHeightMm}` : build.rideHeightMm} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-50}
                          max={20}
                          step={1}
                          value={build.rideHeightMm}
                          onChange={(e) =>
                            setBuild((prev) => ({ ...prev, rideHeightMm: Number(e.target.value) }))
                          }
                          className="fr-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-semibold mb-1">
                          <span>Camber Angle</span>
                          <span className="tabular-nums text-[#6ee08e]">
                            {build.camberDeg.toFixed(1)}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-15}
                          max={0}
                          step={0.5}
                          value={build.camberDeg}
                          onChange={(e) =>
                            setBuild((prev) => ({ ...prev, camberDeg: Number(e.target.value) }))
                          }
                          className="fr-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-semibold mb-1">
                          <span>Wheel Offset</span>
                          <span className="tabular-nums text-[#6ee08e]">
                            {build.wheelOffsetMm > 0 ? `+${build.wheelOffsetMm}` : build.wheelOffsetMm} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-15}
                          max={35}
                          step={1}
                          value={build.wheelOffsetMm}
                          onChange={(e) =>
                            setBuild((prev) => ({ ...prev, wheelOffsetMm: Number(e.target.value) }))
                          }
                          className="fr-slider"
                        />
                      </div>
                    </section>

                    <section className="pt-3 border-t comic-divider space-y-2">
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        Statistik Build
                      </span>
                      {(
                        [
                          { label: 'Power', val: totalStats.power },
                          { label: 'Angle', val: totalStats.angle },
                          { label: 'Grip', val: totalStats.grip },
                          { label: 'Style', val: totalStats.style },
                        ] as const
                      ).map((s) => (
                        <div key={s.label}>
                          <div className="flex justify-between text-[10px] font-bold mb-0.5">
                            <span className="uppercase text-[#d6dce4]">{s.label}</span>
                            <span className="tabular-nums text-[#6ee08e]">{s.val}</span>
                          </div>
                          <div className="h-[8px] w-full rounded-sm bg-[#0f1217] border-[1.5px] border-[#0e1014] overflow-hidden">
                            <div
                              className="h-full bg-[#6ee08e] transition-all duration-200"
                              style={{ width: `${s.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </section>
                  </>
                )}
              </div>
            </aside>
          )}
        </>
      )}

      {/* ==================== RC CAR ARENA (1:10 SCALE) UI ==================== */}
      {mode === 'drive' && (
        <>
          {/* Responsive Top Bar */}
          <div className="safe-top safe-x pointer-events-none absolute top-0 left-0 right-0 z-30 flex items-start justify-between gap-1.5">
            {/* Top-Left Navigation + Arena Selector */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => handleToggleMode('garage')}
                className="comic-btn comic-panel rounded h-[34px] px-2 md:px-2.5 flex items-center gap-1 text-[10px] md:text-[10.5px] font-extrabold tracking-[0.06em] uppercase text-white hover:text-[#6ee08e] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#6ee08e] shrink-0" />
                <span className="hidden sm:inline">Garasi</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.resetDrivePosition()}
                className="comic-btn comic-panel rounded w-[34px] h-[34px] flex items-center justify-center text-white cursor-pointer"
                title="Reset ke garis start (R)"
                aria-label="Reset posisi"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              {/* 2 RC Arena Switcher */}
              <div className="comic-panel rounded p-0.5 flex items-center h-[34px]">
                {RC_ARENAS.map((ar) => {
                  const active = telemetry.arena === ar.id;
                  return (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => engineRef.current?.setArena(ar.id as RcArenaId)}
                      className={`h-full px-2 md:px-2.5 rounded-sm text-[9px] md:text-[10px] font-extrabold uppercase tracking-[0.05em] cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#ff7f32] text-[#111317]'
                          : 'text-[#c8cfd8] hover:text-white'
                      }`}
                    >
                      {ar.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Top-Right: Compact Controls */}
            <div className="pointer-events-auto flex items-center gap-1 shrink-0">
              {/* Compact Lap / Best Lap pill (Desktop & wider tablets) */}
              <div className="hidden md:flex comic-panel rounded h-[34px] px-2.5 items-center gap-2.5 text-[10px] font-bold tabular-nums">
                <span className="text-[#c8cfd8]">
                  LAP <strong className="text-[#6ee08e]">{telemetry.lap}</strong>
                </span>
                <span className="text-white">{formatLapTime(telemetry.lapTimeMs)}</span>
                <span className="text-[#9ea6b2]">
                  BEST <strong className="text-[#f5c842]">{formatLapTime(telemetry.bestLapMs)}</strong>
                </span>
              </div>

              <div className="comic-panel rounded p-0.5 flex items-center h-[34px]">
                {(['AT', 'MT'] as TransmissionMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setTransmission(m);
                      engineRef.current?.setTransmissionMode(m);
                    }}
                    className={`h-full px-1.5 md:px-2 rounded-sm text-[9px] md:text-[10px] font-extrabold tracking-[0.06em] cursor-pointer ${
                      transmission === m
                        ? 'bg-[#6ee08e] text-[#111317]'
                        : 'text-[#c8cfd8] hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  clearAllTouchPointers();
                  setShowTouchPad((v) => !v);
                }}
                className={`comic-btn rounded w-[34px] h-[34px] flex items-center justify-center cursor-pointer ${
                  showTouchPad ? 'bg-[#6ee08e] text-[#111317]' : 'comic-panel text-white'
                }`}
                title="Tampilkan/sembunyikan tombol kontrol layar"
                aria-label="Toggle touch controls"
              >
                <Gamepad2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setMuted(engineRef.current?.toggleMute() ?? !muted)}
                className="comic-btn comic-panel rounded w-[34px] h-[34px] flex items-center justify-center text-white cursor-pointer"
                aria-label="Mute"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 md:w-3.5 md:h-3.5" />
                ) : (
                  <Volume2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Center-Top: Rear-View Mirror (Stand & Chase only) + Drift Combo / Clipping Badge + Mobile Lap Strip */}
          <div className="pointer-events-none safe-top absolute top-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 pt-[42px] md:pt-0">
            <div
              className={`p-[2px] bg-[#0e1014] rounded-md shadow-[3px_3px_0px_#0e1014] ${
                telemetry.rcCamera === 'topdown' ? 'hidden' : 'block'
              }`}
            >
              <div
                ref={mirrorRef}
                className="w-[38vw] min-w-[126px] max-w-[172px] h-[38px] sm:h-[46px] md:w-[228px] md:max-w-none md:h-[60px] rounded-[3px] overflow-hidden bg-transparent relative"
              >
                <span className="absolute top-0.5 left-1 text-[7px] md:text-[8px] font-extrabold tracking-[0.12em] uppercase text-white/80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
                  SPION
                </span>
              </div>
            </div>

            {/* Mobile compact Lap / Best / Score strip */}
            <div className="md:hidden comic-panel rounded px-2 py-0.5 flex items-center gap-2 text-[9px] font-bold tabular-nums">
              <span className="text-[#c8cfd8]">
                L<strong className="text-[#6ee08e]">{telemetry.lap}</strong> {formatLapTime(telemetry.lapTimeMs)}
              </span>
              <span className="text-white/25">|</span>
              <span className="text-[#f5c842]">
                SKOR {telemetry.driftScore.toLocaleString('id-ID')}
              </span>
            </div>

            {/* Live Drift Angle + Combo Multiplier + Clipping Zone Pop */}
            {(telemetry.liveDriftPoints > 0 || (telemetry.drifting && telemetry.slipDeg >= 10)) && (
              <div
                className={`comic-panel rounded px-2.5 py-0.5 font-display text-[13px] md:text-[16px] font-extrabold tracking-[0.06em] uppercase tabular-nums leading-tight flex items-center gap-2 ${
                  telemetry.inClippingZone
                    ? 'border-[#6ee08e] text-[#6ee08e]'
                    : 'border-[#ff7f32] text-[#ff9f43]'
                }`}
              >
                <span>
                  {telemetry.inClippingZone ? 'CLIP!' : `DRIFT ${telemetry.slipDeg}°`}
                </span>
                <span className="text-white">
                  +{telemetry.liveDriftPoints}
                </span>
                <span className="text-[#f5c842]">x{telemetry.comboMultiplier}</span>
              </div>
            )}
          </div>

          {/* Bottom Controls + Compact Speedometer/RPM/Gear HUD */}
          {showTouchPad ? (
            <div className="safe-bottom safe-x pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-1.5 sm:gap-3">
              {/* Left Thumb Zone: GYRO & CAM ABOVE Steering (◀ ▶) */}
              <div className="pointer-events-auto flex flex-col items-start gap-1.5 shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleGyro()}
                    className={`drive-pad-btn comic-btn rounded-md px-2 h-8 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.05em] cursor-pointer whitespace-nowrap ${
                      telemetry.gyroEnabled
                        ? 'bg-[#6ee08e] text-[#111317]'
                        : 'comic-panel text-[#c8cfd8]'
                    }`}
                  >
                    GYRO: {telemetry.gyroEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.cycleRcCamera()}
                    className="drive-pad-btn comic-btn comic-panel rounded-md px-2 h-8 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.05em] text-[#f5c842] cursor-pointer whitespace-nowrap"
                  >
                    CAM: {RC_CAMERAS.find((c) => c.id === telemetry.rcCamera)?.label ?? 'Stand'}
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerPitRepair()}
                    className={`drive-pad-btn comic-btn rounded-md px-2 h-8 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-[0.05em] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      telemetry.pitActive
                        ? 'bg-[#ff9f43] text-[#111317]'
                        : 'comic-panel text-[#6ee08e]'
                    }`}
                    title="Pit / setel suspensi & roda (P)"
                  >
                    <Wrench className="w-3 h-3 stroke-[2.5]" />
                    <span>PIT</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    {...touchBind('left')}
                    className={`drive-pad-btn comic-btn w-13 h-14 sm:w-16 sm:h-16 rounded-md flex items-center justify-center cursor-pointer ${
                      pressedTouch.left
                        ? 'bg-[#6ee08e] text-[#111317]'
                        : 'comic-panel text-white'
                    }`}
                    aria-label="Belok kiri"
                  >
                    <ChevronLeft className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.6]" />
                  </button>
                  <button
                    type="button"
                    {...touchBind('right')}
                    className={`drive-pad-btn comic-btn w-13 h-14 sm:w-16 sm:h-16 rounded-md flex items-center justify-center cursor-pointer ${
                      pressedTouch.right
                        ? 'bg-[#6ee08e] text-[#111317]'
                        : 'comic-panel text-white'
                    }`}
                    aria-label="Belok kanan"
                  >
                    <ChevronRight className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.6]" />
                  </button>
                </div>
              </div>

              {/* Compact Center-Bottom Telemetry HUD */}
              <div className="flex-1 min-w-[90px] max-w-[144px] sm:max-w-[196px] mx-auto pointer-events-none">
                <div className="comic-panel rounded-md px-2 py-1 sm:px-3 sm:py-1.5 space-y-1">
                  <div className="flex items-end justify-between gap-1">
                    <div className="flex items-baseline gap-0.5 sm:gap-1">
                      <span
                        className={`font-display text-[22px] sm:text-[30px] font-extrabold leading-none tabular-nums ${
                          telemetry.limiterActive
                            ? 'text-[#ff4757]'
                            : telemetry.redline
                              ? 'text-[#ff7f32]'
                              : 'text-[#6ee08e]'
                        }`}
                      >
                        {formatGear(telemetry.gear)}
                      </span>
                      <span className="hidden sm:inline px-1 py-0.5 rounded-sm bg-[#0e1014] text-[#dce2e8] text-[8px] font-extrabold tracking-[0.06em]">
                        {telemetry.transmission}
                      </span>
                    </div>

                    <div className="text-right leading-none">
                      <span className="font-display text-[20px] sm:text-[28px] font-extrabold text-white tabular-nums">
                        {telemetry.speedKmh}
                      </span>
                      <span className="block text-[7px] sm:text-[8px] font-bold tracking-[0.1em] uppercase text-[#9ea6b2]">
                        KM/H
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-[1px] sm:gap-[2px] h-1.5 sm:h-2">
                    {Array.from({ length: RPM_SEGMENTS }).map((_, i) => {
                      const lit = i < activeRpmSegs;
                      const isRed = i >= RPM_SEGMENTS - 3;
                      const isWarn = i >= RPM_SEGMENTS - 5 && !isRed;
                      let bg = 'bg-[#101318]';
                      if (lit) {
                        bg = isRed
                          ? 'bg-[#ff4757]'
                          : isWarn
                            ? 'bg-[#ff9f43]'
                            : 'bg-[#6ee08e]';
                      }
                      return (
                        <div
                          key={i}
                          className={`flex-1 h-full rounded-[1px] ${bg}`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Thumb Zone: HB/Drift + MT Shift (-/+) ABOVE REM & GAS */}
              <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2 shrink-0">
                <div className="flex items-center gap-1 sm:gap-1.5">
                  {transmission === 'MT' && (
                    <>
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          engineRef.current?.shiftDown();
                        }}
                        className="drive-pad-btn comic-btn comic-panel w-9 h-9 sm:w-11 sm:h-10 rounded-md flex items-center justify-center text-[#ff9f43] active:bg-[#ff7f32] active:text-[#111317] cursor-pointer"
                        aria-label="Turun gigi"
                      >
                        <ChevronDown className="w-4 h-4 stroke-[2.6]" />
                        <span className="text-[10px] font-extrabold leading-none">-</span>
                      </button>
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          engineRef.current?.shiftUp();
                        }}
                        className="drive-pad-btn comic-btn comic-panel w-9 h-9 sm:w-11 sm:h-10 rounded-md flex items-center justify-center text-[#6ee08e] active:bg-[#6ee08e] active:text-[#111317] cursor-pointer"
                        aria-label="Naik gigi"
                      >
                        <ChevronUp className="w-4 h-4 stroke-[2.6]" />
                        <span className="text-[10px] font-extrabold leading-none">+</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    {...touchBind('handbrake')}
                    className={`drive-pad-btn comic-btn rounded-md px-2.5 sm:px-3.5 h-9 sm:h-10 text-[9.5px] sm:text-[10.5px] font-extrabold uppercase tracking-[0.06em] cursor-pointer whitespace-nowrap ${
                      pressedTouch.handbrake
                        ? 'bg-[#ff7f32] text-[#111317]'
                        : 'comic-panel text-[#ff9f43]'
                    }`}
                    aria-label="Rem tangan / Drift"
                  >
                    HB
                  </button>
                </div>

                <div className="flex items-end gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    {...touchBind('brake')}
                    className={`drive-pad-btn comic-btn rounded-md w-12 h-13 sm:w-14 sm:h-15 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.05em] cursor-pointer ${
                      pressedTouch.brake
                        ? 'bg-[#ff6b6b] text-[#111317]'
                        : 'bg-[#e04242] text-white'
                    }`}
                  >
                    Rem
                  </button>
                  <button
                    type="button"
                    {...touchBind('throttle')}
                    className={`drive-pad-btn comic-btn rounded-md w-14 h-18 sm:w-17 sm:h-20 text-[11px] sm:text-[12px] font-extrabold uppercase tracking-[0.07em] cursor-pointer ${
                      pressedTouch.throttle
                        ? 'bg-[#94f5ae] text-[#111317]'
                        : 'bg-[#6ee08e] text-[#111317]'
                    }`}
                  >
                    Gas
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Bottom-Left: RC Camera Pills + Gyro Toggle + Keybind Hint */}
              <div className="safe-bottom safe-x absolute bottom-0 left-0 z-20 flex flex-col items-start gap-1.5">
                <div className="pointer-events-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleGyro()}
                    className={`comic-btn rounded px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] cursor-pointer ${
                      telemetry.gyroEnabled
                        ? 'bg-[#6ee08e] text-[#111317]'
                        : 'comic-panel text-[#c8cfd8]'
                    }`}
                  >
                    GYRO: {telemetry.gyroEnabled ? 'ON' : 'OFF'}
                  </button>

                  <div className="comic-panel rounded p-0.5 flex items-center">
                    {RC_CAMERAS.map((cam) => {
                      const active = telemetry.rcCamera === cam.id;
                      return (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => engineRef.current?.setRcCamera(cam.id as RcCameraId)}
                          className={`px-2 py-1 rounded-sm text-[9.5px] font-extrabold uppercase tracking-[0.06em] cursor-pointer ${
                            active
                              ? 'bg-[#f5c842] text-[#111317]'
                              : 'text-[#c8cfd8] hover:text-white'
                          }`}
                        >
                          {cam.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerPitRepair()}
                    className={`comic-btn rounded px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] flex items-center gap-1 cursor-pointer ${
                      telemetry.pitActive
                        ? 'bg-[#ff9f43] text-[#111317]'
                        : 'comic-panel text-[#6ee08e] hover:text-white'
                    }`}
                    title="Pit / setel suspensi & roda (P)"
                  >
                    <Wrench className="w-3 h-3 stroke-[2.5]" />
                    <span>PIT</span>
                  </button>
                </div>

                <div className="pointer-events-none hidden sm:flex comic-panel rounded px-2.5 py-1 items-center gap-2 text-[9px] font-bold tracking-[0.06em] uppercase text-[#c8cfd8]">
                  <span><strong className="text-[#6ee08e]">WASD</strong> Drive</span>
                  <span>&middot;</span>
                  <span><strong className="text-[#6ee08e]">Space</strong> Drift</span>
                  <span>&middot;</span>
                  <span><strong className="text-[#f5c842]">C</strong> Cam</span>
                  <span>&middot;</span>
                  <span><strong className="text-[#6ee08e]">G</strong> Gyro</span>
                  <span>&middot;</span>
                  <span><strong className="text-[#ff9f43]">P</strong> Pit</span>
                  <span>&middot;</span>
                  <span><strong className="text-[#6ee08e]">R</strong> Reset</span>
                </div>
              </div>

              {/* Desktop Bottom-Right: Score + Telemetry Cluster */}
              <div className="pointer-events-none safe-bottom safe-x absolute bottom-0 right-0 z-20">
                <div className="comic-panel rounded-md px-3.5 py-2.5 min-w-[216px] space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold pb-1 border-b comic-divider">
                    <span className="text-[#9ea6b2]">SKOR DRIFT</span>
                    <span className="font-display text-[17px] font-extrabold leading-none text-[#f5c842] tabular-nums">
                      {telemetry.driftScore.toLocaleString('id-ID')}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-3">
                    <div className="flex items-end gap-1.5">
                      <span
                        className={`font-display text-[36px] font-extrabold leading-none tabular-nums ${
                          telemetry.limiterActive
                            ? 'text-[#ff4757]'
                            : telemetry.redline
                              ? 'text-[#ff7f32]'
                              : 'text-[#6ee08e]'
                        }`}
                      >
                        {formatGear(telemetry.gear)}
                      </span>
                      <span className="mb-1 px-1.5 py-0.5 rounded-sm bg-[#0e1014] text-[#dce2e8] text-[9px] font-extrabold tracking-[0.08em]">
                        {telemetry.transmission}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="font-display text-[32px] font-extrabold leading-none text-white tabular-nums">
                        {telemetry.speedKmh}
                      </span>
                      <span className="block text-[9px] font-bold tracking-[0.14em] uppercase text-[#9ea6b2]">
                        KM/H
                      </span>
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex items-center gap-[2px] h-2">
                      {Array.from({ length: RPM_SEGMENTS }).map((_, i) => {
                        const lit = i < activeRpmSegs;
                        const isRed = i >= RPM_SEGMENTS - 3;
                        const isWarn = i >= RPM_SEGMENTS - 5 && !isRed;
                        let bg = 'bg-[#101318]';
                        if (lit) {
                          bg = isRed
                            ? 'bg-[#ff4757]'
                            : isWarn
                              ? 'bg-[#ff9f43]'
                              : 'bg-[#6ee08e]';
                        }
                        return (
                          <div
                            key={i}
                            className={`flex-1 h-full rounded-[1px] border border-[#0e1014] ${bg}`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-[9px] font-bold tabular-nums text-[#9ea6b2]">
                      <span>{telemetry.rpm} RPM</span>
                      <span className={telemetry.redline ? 'text-[#ff4757]' : ''}>
                        {telemetry.limiterActive ? 'LIMIT!' : 'RED 7.5K'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
