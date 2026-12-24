import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EngineRevAudio } from './audio';
import {
  loadPermanentGlbCar,
  PERMANENT_GLB_URL,
  type PermanentGlbCarRig,
} from './glbLoader';
import { DriftPhysics, type DriveInputs } from './physics';
import { buildToonGarage, type StudioRig } from './studio';
import { addInkOutline, createToonMaterial } from './toon';
import { buildTestDriveTrack, type DriftTrackRig } from './track';
import {
  CAR_CATALOG,
  type AppMode,
  type BuildConfig,
  type CameraPresetId,
  type CarModelSpec,
  type DriveTelemetry,
  type TransmissionMode,
} from './types';

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      return /swiftshader|llvmpipe|software|basic render/i.test(renderer);
    }
  } catch {
    // ignore
  }
  return false;
}

interface ToonSmokePuff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
}

interface ToonFlameCone {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

const CAMERA_TARGETS: Record<CameraPresetId, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  hero: {
    pos: new THREE.Vector3(-4.05, 1.48, -4.35),
    target: new THREE.Vector3(0, 0.56, 0),
  },
  fitment: {
    pos: new THREE.Vector3(2.35, 0.56, -1.25),
    target: new THREE.Vector3(0.86, 0.34, -1.22),
  },
  rear: {
    pos: new THREE.Vector3(2.65, 1.12, 4.15),
    target: new THREE.Vector3(0, 0.48, 1.35),
  },
  top: {
    pos: new THREE.Vector3(0.35, 5.15, 3.25),
    target: new THREE.Vector3(0, 0.3, 0),
  },
};

export interface ShowroomEngineCallbacks {
  onLoadProgress?: (percent: number) => void;
  onLoadComplete?: (wheelCount: number) => void;
  onLoadError?: (message: string) => void;
  onShowcaseCancel?: () => void;
  onRevStateChange?: (revving: boolean) => void;
  onTelemetry?: (t: DriveTelemetry) => void;
  onContextLost?: (lost: boolean) => void;
}

export class ShowroomEngine {
  private container: HTMLElement;
  private callbacks: ShowroomEngineCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private dirLight!: THREE.DirectionalLight;

  private studio: StudioRig;
  private track: DriftTrackRig;
  private carRig: PermanentGlbCarRig | null = null;
  private currentConfig: BuildConfig;
  private currentSpec: CarModelSpec;
  private audio = new EngineRevAudio();
  private physics = new DriftPhysics();

  private mode: AppMode = 'garage';
  private isSoftwareGl: boolean;

  // Input states (keyboard + mobile touch)
  private keyInputs: DriveInputs = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  };
  private touchInputs: DriveInputs = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  };

  // Smoke & Flame FX pools
  private fxGroup = new THREE.Group();
  private smokePuffs: ToonSmokePuff[] = [];
  private flameCones: ToonFlameCone[] = [];
  private smokeSpawnAccum = 0;
  private driftSmokeAccum = 0;

  // Garage camera transition state
  private transitionActive = false;
  private goalPos = new THREE.Vector3();
  private goalTarget = new THREE.Vector3();
  private autoShowcase = false;
  private showcaseAngle = 0;

  // Rev state
  private revTimer = 0;
  private revDuration = 2.05;
  private flameFiredFlags = [false, false, false];
  private isRevving = false;

  // Telemetry throttle
  private telemetryAccum = 0;

  // Loop & lifecycle
  private rafId: number | null = null;
  private softTimeoutId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private disposed = false;
  private contextLost = false;

  private resizeObserver: ResizeObserver;
  private tmpTipWorld = new THREE.Vector3();
  private tmpCenter = new THREE.Vector3();
  private chaseCamPos = new THREE.Vector3();
  private chaseLookAt = new THREE.Vector3();

  // Rear-View Mirror (Spion Belakang) pipeline
  private mirrorElement: HTMLElement | null = null;
  private mirrorCamera: THREE.PerspectiveCamera;
  private mirrorTarget: THREE.WebGLRenderTarget;
  private mirrorScene: THREE.Scene;
  private mirrorOrthoCam: THREE.OrthographicCamera;
  private mirrorQuadGeo: THREE.PlaneGeometry;
  private mirrorQuadMat: THREE.MeshBasicMaterial;
  private mirrorCamPos = new THREE.Vector3();
  private mirrorLookAt = new THREE.Vector3();
  private containerWidth = 1;
  private containerHeight = 1;

  constructor(
    container: HTMLElement,
    initialConfig: BuildConfig,
    callbacks: ShowroomEngineCallbacks = {}
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentConfig = { ...initialConfig };
    this.currentSpec = this.findSpec(initialConfig.carId);

    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    this.isSoftwareGl = probeGl ? detectSoftwareGl(probeGl) : false;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
    }

    const w = Math.max(window.innerWidth || container.clientWidth, 1);
    const h = Math.max(window.innerHeight || container.clientHeight, 1);
    this.containerWidth = w;
    this.containerHeight = h;
    const aspect = w / h;
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcfd4da);

    this.camera = new THREE.PerspectiveCamera(this.getGarageFov(aspect), aspect, 0.1, 950);
    this.camera.position.copy(CAMERA_TARGETS.hero.pos);
    if (aspect < 1) {
      const pull = Math.min(1.55, 0.92 / Math.max(aspect, 0.45) * 0.65 + 0.62);
      this.camera.position.sub(CAMERA_TARGETS.hero.target).multiplyScalar(pull).add(CAMERA_TARGETS.hero.target);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = isCoarsePointer ? 0.85 : 1.0;
    this.controls.zoomSpeed = isCoarsePointer ? 0.9 : 1.0;
    this.controls.minDistance = 2.05;
    this.controls.maxDistance = 10.5;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.482;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.target.copy(CAMERA_TARGETS.hero.target);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      if (this.mode !== 'garage') return;
      this.transitionActive = false;
      if (this.autoShowcase) {
        this.autoShowcase = false;
        this.callbacks.onShowcaseCancel?.();
      }
    });

    this.setupLighting();

    this.studio = buildToonGarage();
    this.scene.add(this.studio.group);

    this.track = buildTestDriveTrack();
    this.track.group.visible = false;
    this.scene.add(this.track.group);

    this.initToonFxPools();
    this.scene.add(this.fxGroup);

    // Initialize Rear-View Mirror (Spion Belakang) render target & flipped quad
    const rtW = isCoarsePointer ? 288 : 440;
    const rtH = isCoarsePointer ? 90 : 128;
    this.mirrorCamera = new THREE.PerspectiveCamera(48, rtW / rtH, 0.3, 620);
    this.mirrorTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.mirrorTarget.texture.colorSpace = THREE.SRGBColorSpace;
    this.mirrorScene = new THREE.Scene();
    this.mirrorOrthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mirrorQuadGeo = new THREE.PlaneGeometry(2, 2);
    // Flip horizontal UV so mirror behaves like a real car rear-view mirror
    const uvAttr = this.mirrorQuadGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setX(i, 1 - uvAttr.getX(i));
    }
    uvAttr.needsUpdate = true;
    this.mirrorQuadMat = new THREE.MeshBasicMaterial({
      map: this.mirrorTarget.texture,
      depthTest: false,
      depthWrite: false,
    });
    this.mirrorScene.add(new THREE.Mesh(this.mirrorQuadGeo, this.mirrorQuadMat));

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleWindowResize);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.addEventListener('blur', this.handleClearInputs);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    void this.loadPermanentModel();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private async loadPermanentModel() {
    try {
      const rig = await loadPermanentGlbCar(
        PERMANENT_GLB_URL,
        this.currentConfig,
        (pct) => this.callbacks.onLoadProgress?.(pct)
      );
      if (this.disposed) {
        rig.dispose();
        return;
      }
      this.carRig = rig;
      this.scene.add(rig.root);
      rig.applyColor(this.currentConfig.color);
      rig.applyWheelColor(this.currentConfig.wheelColor);
      rig.applyParts(this.currentConfig);
      rig.applyFitment(this.currentConfig);
      this.callbacks.onLoadComplete?.(rig.wheelCount);
    } catch (err) {
      if (this.disposed) return;
      this.callbacks.onLoadError?.(
        err instanceof Error ? err.message : 'Gagal memuat model .GLB.'
      );
    }
  }

  private findSpec(carId: BuildConfig['carId']): CarModelSpec {
    return CAR_CATALOG.find((c) => c.id === carId) || CAR_CATALOG[0];
  }

  private getGarageFov(aspect: number): number {
    if (aspect >= 1) return 38;
    // Widen vertical FOV slightly on portrait phones so the full Silvia S15 stays framed
    return Math.min(54, 38 + (1 - aspect) * 26);
  }

  private getDriveFov(aspect: number): number {
    if (aspect >= 1) return 52;
    return Math.min(72, 52 + (1 - aspect) * 32);
  }

  private handleClearInputs = () => {
    this.keyInputs = { throttle: false, brake: false, left: false, right: false, handbrake: false };
    this.touchInputs = { throttle: false, brake: false, left: false, right: false, handbrake: false };
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.handleClearInputs();
    }
  };

  private handleOrientationChange = () => {
    window.setTimeout(() => this.handleResize(), 120);
  };

  private handleWindowResize = () => {
    this.handleResize();
  };

  public setMirrorElement(el: HTMLElement | null) {
    this.mirrorElement = el;
  }

  private setupLighting() {
    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xcad0d8, 0.18);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 0.96);
    dir.position.set(-5.2, 8.6, -4.4);
    if (!this.isSoftwareGl) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(1024, 1024);
      dir.shadow.camera.near = 1;
      dir.shadow.camera.far = 36;
      const d = 5.5;
      dir.shadow.camera.left = -d;
      dir.shadow.camera.right = d;
      dir.shadow.camera.top = d;
      dir.shadow.camera.bottom = -d;
      dir.shadow.bias = -0.0005;
      dir.shadow.radius = 1.4;
    }
    this.dirLight = dir;
    this.scene.add(dir);
    this.scene.add(dir.target);
  }

  private initToonFxPools() {
    const puffGeo = new THREE.IcosahedronGeometry(0.16, 1);
    const puffMat = createToonMaterial(0xf7f9fb, { twoBand: true });

    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(puffGeo, puffMat);
      addInkOutline(m, 0.014, 180);
      m.visible = false;
      this.fxGroup.add(m);
      this.smokePuffs.push({
        mesh: m,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.75,
        startScale: 0.45,
      });
    }

    const outerGeo = new THREE.ConeGeometry(0.11, 0.44, 7);
    outerGeo.rotateX(Math.PI * 0.5);
    const outerMat = new THREE.MeshBasicMaterial({ color: 0xff6e24 });

    const innerGeo = new THREE.ConeGeometry(0.06, 0.24, 6);
    innerGeo.rotateX(Math.PI * 0.5);
    const innerMat = new THREE.MeshBasicMaterial({ color: 0xffe46b });

    for (let i = 0; i < 4; i++) {
      const cone = new THREE.Mesh(outerGeo, outerMat);
      addInkOutline(cone, 0.012, 180);
      const core = new THREE.Mesh(innerGeo, innerMat);
      core.position.z = -0.06;
      cone.add(core);
      cone.visible = false;
      this.fxGroup.add(cone);
      this.flameCones.push({
        mesh: cone,
        life: 0,
        maxLife: 0.16,
      });
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.mode !== 'drive') return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (code === 'KeyW' || code === 'ArrowUp') this.keyInputs.throttle = true;
    if (code === 'KeyS' || code === 'ArrowDown') this.keyInputs.brake = true;
    if (code === 'KeyA' || code === 'ArrowLeft') this.keyInputs.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') this.keyInputs.right = true;
    if (code === 'Space') this.keyInputs.handbrake = true;

    if (!e.repeat) {
      if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
        if (this.physics.transmission === 'MT') this.physics.upshift();
      }
      if (code === 'KeyQ' || code === 'ControlLeft' || code === 'ControlRight') {
        if (this.physics.transmission === 'MT') this.physics.downshift();
      }
      if (code === 'KeyR') {
        this.resetDrivePosition();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') this.keyInputs.throttle = false;
    if (code === 'KeyS' || code === 'ArrowDown') this.keyInputs.brake = false;
    if (code === 'KeyA' || code === 'ArrowLeft') this.keyInputs.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') this.keyInputs.right = false;
    if (code === 'Space') this.keyInputs.handbrake = false;
  };

  public setMode(nextMode: AppMode) {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.transitionActive = false;
    this.autoShowcase = false;
    this.clearFx();

    if (nextMode === 'drive') {
      this.studio.group.visible = false;
      this.track.group.visible = true;
      this.scene.background = new THREE.Color(0x9ecdf8);
      this.scene.fog = new THREE.Fog(0x9ecdf8, 240, 780);
      this.controls.enabled = false;
      this.camera.fov = this.getDriveFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();

      this.physics.reset();
      if (this.carRig) {
        this.carRig.root.position.set(0, 0, 0);
        this.carRig.root.rotation.set(0, 0, 0);
        this.carRig.bodyGroup.position.x = 0;
        this.carRig.setDriveMotion(0, 0, 0, 0);
      }

      // Snap chase cam behind S15 instantly (wider pull-back on portrait phones)
      const portraitPull = this.camera.aspect < 1 ? 1.45 : 0;
      this.camera.position.set(0, 2.55 + portraitPull * 0.45, 6.2 + portraitPull);
      this.chaseCamPos.copy(this.camera.position);
      this.chaseLookAt.set(0, 0.85, -1.5);
      this.camera.lookAt(this.chaseLookAt);

      // Shadow frustum widens slightly for outdoor road clarity
      if (!this.isSoftwareGl) {
        const d = 12;
        this.dirLight.shadow.camera.left = -d;
        this.dirLight.shadow.camera.right = d;
        this.dirLight.shadow.camera.top = d;
        this.dirLight.shadow.camera.bottom = -d;
        this.dirLight.shadow.camera.updateProjectionMatrix();
      }

      this.audio.unlock();
      this.audio.startDrivingLoop(this.currentSpec);
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
    } else {
      this.audio.stopDrivingLoop();
      this.track.group.visible = false;
      this.studio.group.visible = true;
      this.scene.background = new THREE.Color(0xcfd4da);
      this.scene.fog = null;
      this.controls.enabled = true;
      this.camera.fov = this.getGarageFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();

      // Clear held inputs
      this.handleClearInputs();

      if (this.carRig) {
        this.carRig.root.position.set(0, 0, 0);
        this.carRig.root.rotation.set(0, 0, 0);
        this.carRig.bodyGroup.position.x = 0;
        this.carRig.setDriveMotion(0, 0, 0, 0);
        this.carRig.applyFitment(this.currentConfig);
      }

      this.dirLight.position.set(-5.2, 8.6, -4.4);
      this.dirLight.target.position.set(0, 0, 0);
      if (!this.isSoftwareGl) {
        const d = 5.5;
        this.dirLight.shadow.camera.left = -d;
        this.dirLight.shadow.camera.right = d;
        this.dirLight.shadow.camera.top = d;
        this.dirLight.shadow.camera.bottom = -d;
        this.dirLight.shadow.camera.updateProjectionMatrix();
      }

      this.camera.position.copy(CAMERA_TARGETS.hero.pos);
      if (this.camera.aspect < 1) {
        this.camera.position.sub(CAMERA_TARGETS.hero.target).multiplyScalar(1.22).add(CAMERA_TARGETS.hero.target);
      }
      this.controls.target.copy(CAMERA_TARGETS.hero.target);
      this.controls.update();
    }
  }

  public setTransmissionMode(mode: TransmissionMode) {
    this.physics.setTransmission(mode);
    if (this.mode === 'drive') {
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
    }
  }

  public shiftUp() {
    if (this.mode === 'drive' && this.physics.transmission === 'MT') {
      this.physics.upshift();
    }
  }

  public shiftDown() {
    if (this.mode === 'drive' && this.physics.transmission === 'MT') {
      this.physics.downshift();
    }
  }

  public resetDrivePosition() {
    this.physics.reset();
    if (this.carRig) {
      this.carRig.root.position.set(0, 0, 0);
      this.carRig.root.rotation.set(0, 0, 0);
      this.carRig.setDriveMotion(0, 0, 0, 0);
    }
    this.clearFx();
  }

  public setTouchInput(partial: Partial<DriveInputs>) {
    this.touchInputs = { ...this.touchInputs, ...partial };
    if (partial.throttle || partial.brake || partial.left || partial.right || partial.handbrake) {
      this.audio.unlock();
    }
  }

  public unlockAudio() {
    this.audio.unlock();
  }

  public applyBuild(cfg: BuildConfig) {
    this.currentConfig = { ...cfg };
    this.currentSpec = this.findSpec(cfg.carId);
    if (this.carRig) {
      this.carRig.applyColor(this.currentConfig.color);
      this.carRig.applyWheelColor(this.currentConfig.wheelColor);
      this.carRig.applyParts(this.currentConfig);
      this.carRig.applyFitment(this.currentConfig);
    }
  }

  public setCameraPreset(presetId: CameraPresetId) {
    if (this.mode !== 'garage') return;
    const preset = CAMERA_TARGETS[presetId];
    if (!preset) return;
    this.autoShowcase = false;
    this.goalPos.copy(preset.pos);
    if (this.camera.aspect < 1 && presetId !== 'fitment') {
      this.goalPos.sub(preset.target).multiplyScalar(1.22).add(preset.target);
    }
    this.goalTarget.copy(preset.target);
    this.transitionActive = true;
  }

  public setAutoShowcase(enabled: boolean) {
    if (this.mode !== 'garage') return;
    this.autoShowcase = enabled;
    if (enabled) {
      this.transitionActive = false;
      const dx = this.camera.position.x - this.controls.target.x;
      const dz = this.camera.position.z - this.controls.target.z;
      this.showcaseAngle = Math.atan2(dx, dz);
    }
  }

  public triggerRev() {
    if (!this.carRig || this.mode !== 'garage') return;
    const aggressive = this.currentConfig.exhaust !== 'stock';
    this.audio.unlock();
    this.audio.triggerRev(this.currentSpec, aggressive);
    this.revTimer = this.revDuration;
    this.flameFiredFlags = [false, false, false];
    this.smokeSpawnAccum = 0.08;
    if (!this.isRevving) {
      this.isRevving = true;
      this.callbacks.onRevStateChange?.(true);
    }
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  private clearFx() {
    for (const p of this.smokePuffs) {
      p.life = 0;
      p.mesh.visible = false;
    }
    for (const f of this.flameCones) {
      f.life = 0;
      f.mesh.visible = false;
    }
  }

  private spawnSmokePuff() {
    if (!this.carRig) return;
    const tips = this.carRig.exhaustTipPositions;
    const offset = this.carRig.bodyGroup.position;

    for (const tip of tips) {
      const puff = this.smokePuffs.find((p) => p.life <= 0);
      if (!puff) return;
      this.tmpTipWorld.copy(tip).add(offset);

      puff.life = 0.58 + Math.random() * 0.32;
      puff.maxLife = puff.life;
      puff.startScale = 0.42 + Math.random() * 0.18;
      puff.mesh.position.set(
        this.tmpTipWorld.x + (Math.random() - 0.5) * 0.05,
        this.tmpTipWorld.y + 0.02,
        this.tmpTipWorld.z + 0.08
      );
      puff.vel.set(
        (Math.random() - 0.5) * 0.42,
        0.55 + Math.random() * 0.45,
        1.45 + Math.random() * 1.15
      );
      puff.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      puff.mesh.scale.setScalar(puff.startScale);
      puff.mesh.visible = true;
    }
  }

  private spawnDriftSmoke(intensity: number) {
    if (!this.carRig) return;
    for (const localTire of this.carRig.rearTireLocalPositions) {
      const puff = this.smokePuffs.find((p) => p.life <= 0);
      if (!puff) return;

      this.tmpTipWorld.copy(localTire);
      this.carRig.root.localToWorld(this.tmpTipWorld);

      puff.life = 0.52 + Math.random() * 0.42;
      puff.maxLife = puff.life;
      puff.startScale = (0.65 + intensity * 0.65) * (0.85 + Math.random() * 0.3);
      puff.mesh.position.set(
        this.tmpTipWorld.x + (Math.random() - 0.5) * 0.18,
        0.16 + Math.random() * 0.08,
        this.tmpTipWorld.z + (Math.random() - 0.5) * 0.18
      );
      puff.vel.set(
        (Math.random() - 0.5) * 0.9,
        0.55 + Math.random() * 0.55,
        (Math.random() - 0.5) * 0.9
      );
      puff.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      puff.mesh.scale.setScalar(puff.startScale);
      puff.mesh.visible = true;
    }
  }

  private spawnFlamePop() {
    if (!this.carRig) return;
    const tips = this.carRig.exhaustTipPositions;
    const offset = this.carRig.bodyGroup.position;

    tips.forEach((tip, i) => {
      const cone = this.flameCones[i % this.flameCones.length];
      this.tmpTipWorld.copy(tip).add(offset);
      cone.life = 0.13 + Math.random() * 0.05;
      cone.maxLife = cone.life;
      cone.mesh.position.set(this.tmpTipWorld.x, this.tmpTipWorld.y, this.tmpTipWorld.z + 0.2);
      cone.mesh.scale.set(1, 1, 0.8 + Math.random() * 0.55);
      cone.mesh.visible = true;
    });
  }

  private updateFx(dt: number) {
    for (const p of this.smokePuffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      const norm = p.life / p.maxLife;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.z *= 0.96;
      p.vel.x *= 0.96;
      const s =
        norm > 0.25
          ? THREE.MathUtils.lerp(p.startScale, p.startScale * 2.4, 1 - (norm - 0.25) / 0.75)
          : p.startScale * 2.4 * (norm / 0.25);
      p.mesh.scale.setScalar(Math.max(0.01, s));
      p.mesh.rotation.y += dt * 1.4;
    }

    for (const f of this.flameCones) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.mesh.visible = false; continue; }
      const norm = f.life / f.maxLife;
      f.mesh.scale.set(0.75 + norm * 0.45, 0.75 + norm * 0.45, 0.6 + norm * 0.8);
    }
  }

  private updateRev(dt: number) {
    if (this.mode !== 'garage') return;
    if (this.revTimer > 0 && this.carRig) {
      this.revTimer -= dt;
      const progress = 1 - Math.max(0, this.revTimer) / this.revDuration;
      const vibAmp =
        progress < 0.35
          ? THREE.MathUtils.smoothstep(progress, 0, 0.32)
          : 1 - THREE.MathUtils.smoothstep(progress, 0.35, 1.0);

      this.carRig.setRevVibration(vibAmp * 0.95, this.elapsed);

      this.smokeSpawnAccum += dt;
      if (this.smokeSpawnAccum >= 0.085 && progress < 0.78) {
        this.smokeSpawnAccum = 0;
        this.spawnSmokePuff();
      }

      [0.44, 0.57, 0.69].forEach((pt, idx) => {
        if (!this.flameFiredFlags[idx] && progress >= pt) {
          this.flameFiredFlags[idx] = true;
          this.spawnFlamePop();
        }
      });

      if (this.revTimer <= 0) {
        this.revTimer = 0;
        this.carRig.setRevVibration(0, this.elapsed);
        if (this.isRevving) {
          this.isRevving = false;
          this.callbacks.onRevStateChange?.(false);
        }
      }
    }
  }

  private updateDriveMode(dt: number) {
    const merged: DriveInputs = {
      throttle: this.keyInputs.throttle || this.touchInputs.throttle,
      brake: this.keyInputs.brake || this.touchInputs.brake,
      left: this.keyInputs.left || this.touchInputs.left,
      right: this.keyInputs.right || this.touchInputs.right,
      handbrake: this.keyInputs.handbrake || this.touchInputs.handbrake,
    };

    this.physics.step(dt, merged, this.currentSpec);

    if (this.carRig) {
      this.carRig.root.position.set(this.physics.x, 0, this.physics.z);
      this.carRig.root.rotation.y = this.physics.heading;
      this.carRig.setDriveMotion(
        this.physics.steerAngle,
        this.physics.wheelSpin,
        this.physics.pitch,
        this.physics.roll
      );
    }

    // Track light follows car so shadows stay crisp across whole 160m arena!
    this.dirLight.position.set(this.physics.x - 10, 14, this.physics.z - 8);
    this.dirLight.target.position.set(this.physics.x, 0, this.physics.z);

    // Tire smoke when drifting or holding handbrake
    if (this.physics.slipAmount > 0.22) {
      this.driftSmokeAccum += dt;
      if (this.driftSmokeAccum >= 0.045) {
        this.driftSmokeAccum = 0;
        this.spawnDriftSmoke(this.physics.slipAmount);
      }
    }

    // Continuous 5-layer JDM RPM audio, turbo spool/BOV, tire screech & wind rush
    this.audio.updateDrivingEngine(
      this.physics.rpm,
      merged.throttle,
      this.physics.limiterActive,
      this.physics.slipAmount,
      this.physics.speedKmh,
      this.physics.gear,
      dt,
      this.currentSpec
    );

    // Dynamic Chase Camera (zooms out gently at high speed & follows drift angle!)
    const speedZoom = Math.min(1.65, this.physics.speedKmh / 115);
    const camHeading =
      this.physics.speedKmh > 12
        ? Math.atan2(-this.physics.vx, -this.physics.vz) * 0.35 + this.physics.heading * 0.65
        : this.physics.heading;

    const portraitExtra = this.camera.aspect < 1 ? 1.4 : 0;
    const behindDist = 6.15 + speedZoom + portraitExtra;
    const targetCamX = this.physics.x + Math.sin(camHeading) * behindDist;
    const targetCamZ = this.physics.z + Math.cos(camHeading) * behindDist;
    const targetCamY = 2.42 + speedZoom * 0.35 + portraitExtra * 0.32;

    const alpha = 1 - Math.exp(-6.2 * dt);
    this.chaseCamPos.x = THREE.MathUtils.lerp(this.chaseCamPos.x, targetCamX, alpha);
    this.chaseCamPos.y = THREE.MathUtils.lerp(this.chaseCamPos.y, targetCamY, alpha);
    this.chaseCamPos.z = THREE.MathUtils.lerp(this.chaseCamPos.z, targetCamZ, alpha);
    this.camera.position.copy(this.chaseCamPos);

    const lookFwdX = -Math.sin(this.physics.heading) * 2.1;
    const lookFwdZ = -Math.cos(this.physics.heading) * 2.1;
    this.chaseLookAt.lerp(
      this.tmpCenter.set(this.physics.x + lookFwdX, 0.85, this.physics.z + lookFwdZ),
      1 - Math.exp(-9 * dt)
    );
    this.camera.lookAt(this.chaseLookAt);

    // Send throttled HUD telemetry (~20 Hz)
    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.05) {
      this.telemetryAccum = 0;
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
    }
  }

  private updateGarageCamera(dt: number) {
    if (this.transitionActive) {
      const alpha = 1 - Math.exp(-6.0 * dt);
      this.camera.position.lerp(this.goalPos, alpha);
      this.controls.target.lerp(this.goalTarget, alpha);
      if (
        this.camera.position.distanceTo(this.goalPos) < 0.015 &&
        this.controls.target.distanceTo(this.goalTarget) < 0.015
      ) {
        this.camera.position.copy(this.goalPos);
        this.controls.target.copy(this.goalTarget);
        this.transitionActive = false;
      }
    } else if (this.autoShowcase) {
      this.showcaseAngle += dt * 0.22;
      const radius = 5.35;
      this.controls.target.lerp(this.tmpCenter.set(0, 0.56, 0), 1 - Math.exp(-4 * dt));
      this.camera.position.x = Math.sin(this.showcaseAngle) * radius;
      this.camera.position.z = Math.cos(this.showcaseAngle) * radius;
      this.camera.position.y = THREE.MathUtils.lerp(
        this.camera.position.y,
        1.48,
        1 - Math.exp(-3 * dt)
      );
    }

    this.controls.update();
    if (this.camera.position.y < 0.22) this.camera.position.y = 0.22;
  }

  private handleResize() {
    if (this.disposed) return;
    const w = Math.max(window.innerWidth || this.container.clientWidth, 1);
    const h = Math.max(window.innerHeight || this.container.clientHeight, 1);
    this.containerWidth = w;
    this.containerHeight = h;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = this.mode === 'drive' ? this.getDriveFov(aspect) : this.getGarageFov(aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.callbacks.onContextLost?.(false);
    this.scheduleNextFrame();
  };

  private renderRearViewMirror() {
    if (!this.mirrorElement || !this.carRig || this.isSoftwareGl) return;
    const rect = this.mirrorElement.getBoundingClientRect();
    if (rect.width < 16 || rect.height < 12) return;

    const backX = Math.sin(this.physics.heading);
    const backZ = Math.cos(this.physics.heading);
    this.mirrorCamPos.set(
      this.physics.x + backX * 1.15,
      1.54,
      this.physics.z + backZ * 1.15
    );
    this.mirrorLookAt.set(
      this.physics.x + backX * 32,
      1.2,
      this.physics.z + backZ * 32
    );

    const mirrorAspect = rect.width / rect.height;
    if (Math.abs(this.mirrorCamera.aspect - mirrorAspect) > 0.02) {
      this.mirrorCamera.aspect = mirrorAspect;
      this.mirrorCamera.updateProjectionMatrix();
    }
    this.mirrorCamera.position.copy(this.mirrorCamPos);
    this.mirrorCamera.lookAt(this.mirrorLookAt);

    // 1. Render scene rearward into compact mirror WebGLRenderTarget
    this.renderer.setRenderTarget(this.mirrorTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.mirrorCamera);
    this.renderer.setRenderTarget(null);

    // 2. Blit horizontally mirrored quad onto exact screen bezel rectangle
    const x = Math.round(rect.left);
    const y = Math.round(this.containerHeight - rect.bottom);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);

    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setScissorTest(true);
    this.renderer.setViewport(x, y, w, h);
    this.renderer.setScissor(x, y, w, h);
    this.renderer.render(this.mirrorScene, this.mirrorOrthoCam);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.containerWidth, this.containerHeight);
    this.renderer.autoClear = prevAutoClear;
  }

  private renderFrame = () => {
    if (this.disposed || this.contextLost) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.elapsed += dt;

    if (this.mode === 'drive') {
      this.updateDriveMode(dt);
    } else {
      this.updateGarageCamera(dt);
      this.updateRev(dt);
    }
    this.updateFx(dt);

    this.renderer.render(this.scene, this.camera);
    if (this.mode === 'drive') {
      this.renderRearViewMirror();
    }
    this.scheduleNextFrame();
  };

  private scheduleNextFrame() {
    if (this.disposed || this.contextLost) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext();
      if ('fenceSync' in gl) {
        const gl2 = gl as WebGL2RenderingContext;
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (this.disposed || this.contextLost) return;
          if (sync) {
            const status = gl2.clientWaitSync(sync, 0, 0);
            if (status === gl2.TIMEOUT_EXPIRED) {
              this.softTimeoutId = window.setTimeout(poll, 16);
              return;
            }
            gl2.deleteSync(sync);
          }
          this.softTimeoutId = window.setTimeout(() => {
            this.rafId = requestAnimationFrame(this.renderFrame);
          }, 80);
        };
        poll();
      } else {
        this.softTimeoutId = window.setTimeout(() => {
          this.rafId = requestAnimationFrame(this.renderFrame);
        }, 80);
      }
    } else {
      this.rafId = requestAnimationFrame(this.renderFrame);
    }
  }

  public dispose() {
    this.disposed = true;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleWindowResize);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.removeEventListener('blur', this.handleClearInputs);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.softTimeoutId !== null) {
      clearTimeout(this.softTimeoutId);
      this.softTimeoutId = null;
    }
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.mirrorTarget.dispose();
    this.mirrorQuadGeo.dispose();
    this.mirrorQuadMat.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.carRig) {
      this.carRig.dispose();
      this.carRig = null;
    }
    this.studio.dispose();
    this.track.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
