import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EngineRevAudio } from './audio';
import {
  buildFullBodyDriverRig,
  buildWorkbenchMechanicRig,
  type FullBodyDriverRig,
  type TunePartKind,
  type WorkbenchMechanicRig,
} from './giantHuman';
import {
  loadPermanentGlbCar,
  PERMANENT_GLB_URL,
  type PermanentGlbCarRig,
} from './glbLoader';
import { DriftPhysics, type DriveInputs } from './physics';
import { buildToonGarage, type StudioRig } from './studio';
import { addInkOutline, createToonMaterial } from './toon';
import { buildTestDriveTrack, type DriftTrackRig, type RcArenaData } from './track';
import {
  CAR_CATALOG,
  RC_SCALE_FACTOR,
  type AppMode,
  type BuildConfig,
  type CameraPresetId,
  type CarModelSpec,
  type DriveTelemetry,
  type RcArenaId,
  type RcCameraId,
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
  baseScale: number;
}

const WORKBENCH_CAR_ROT_Y = Math.PI * 0.5; // faces left (-X) along 1.80×1.00 m cutting mat

const CAMERA_TARGETS: Record<CameraPresetId, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  hero: {
    pos: new THREE.Vector3(-1.26, 0.68, 1.48),
    target: new THREE.Vector3(0.0, 0.16, -0.04),
  },
  fitment: {
    pos: new THREE.Vector3(-0.56, 0.23, 0.88),
    target: new THREE.Vector3(-0.36, 0.10, 0.22),
  },
  rear: {
    pos: new THREE.Vector3(1.24, 0.54, 1.38),
    target: new THREE.Vector3(0.18, 0.17, 0.0),
  },
  top: {
    pos: new THREE.Vector3(0.02, 1.72, 0.92),
    target: new THREE.Vector3(0.0, 0.08, -0.04),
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
  private ambientLight!: THREE.AmbientLight;
  private dirLight!: THREE.DirectionalLight;
  private deskLampLight!: THREE.PointLight;

  private studio: StudioRig;
  private track: DriftTrackRig;
  private activeArena: RcArenaId = 'indoor';
  private activeArenaData: RcArenaData;
  private rcCamera: RcCameraId = 'stand';
  private carRig: PermanentGlbCarRig | null = null;
  private currentConfig: BuildConfig;
  private currentSpec: CarModelSpec;
  private audio = new EngineRevAudio();
  private physics = new DriftPhysics();
  private workbenchMechanic: WorkbenchMechanicRig;
  private driverRig: FullBodyDriverRig;
  private hasAppliedUserBuild = false;
  private lastTuneTriggerAt = 0;
  private chaseReverseBlend = 1; // +1 behind car (fwd/stop), -1 in front (reverse)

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
  private smokeMat: THREE.MeshToonMaterial | null = null;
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
  private tmpFxVec = new THREE.Vector3();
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
  private tmpClearColor = new THREE.Color();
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
    this.scene.background = new THREE.Color(0xe4ddd0);

    this.camera = new THREE.PerspectiveCamera(this.getGarageFov(aspect), aspect, 0.03, 160);
    this.camera.position.copy(CAMERA_TARGETS.hero.pos);
    if (aspect < 1) {
      const pull = Math.min(1.48, 0.88 / Math.max(aspect, 0.45) * 0.62 + 0.56);
      this.camera.position.sub(CAMERA_TARGETS.hero.target).multiplyScalar(pull).add(CAMERA_TARGETS.hero.target);
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = isCoarsePointer ? 0.85 : 1.0;
    this.controls.zoomSpeed = isCoarsePointer ? 0.9 : 1.0;
    this.controls.minDistance = 0.82;
    this.controls.maxDistance = 2.95;
    this.controls.minPolarAngle = 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minAzimuthAngle = -1.35;
    this.controls.maxAzimuthAngle = 1.35;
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

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy?.() ?? 4;
    this.studio = buildToonGarage(maxAniso);
    this.scene.add(this.studio.group);

    this.track = buildTestDriveTrack(maxAniso);
    this.track.group.visible = false;
    this.activeArenaData = this.track.setArena('indoor');
    this.physics.setArena(this.activeArenaData);
    this.scene.add(this.track.group);

    this.initToonFxPools();
    this.scene.add(this.fxGroup);

    this.workbenchMechanic = buildWorkbenchMechanicRig();
    this.scene.add(this.workbenchMechanic.group);

    this.driverRig = buildFullBodyDriverRig();
    this.driverRig.group.visible = false;
    this.placeDriverForArena(this.activeArenaData);
    this.scene.add(this.driverRig.group);

    // Initialize Rear-View Mirror (Spion Belakang) render target & flipped quad (active on all devices!)
    const rtW = this.isSoftwareGl || isCoarsePointer ? 256 : 420;
    const rtH = this.isSoftwareGl || isCoarsePointer ? 76 : 120;
    this.mirrorCamera = new THREE.PerspectiveCamera(52, rtW / rtH, 0.05, 90);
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
      toneMapped: false,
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
      rig.setScaleMode('rc');
      rig.root.rotation.set(0, WORKBENCH_CAR_ROT_Y, 0);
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
    if (this.rcCamera === 'stand') {
      const base = this.activeArenaData?.standCamFov ?? 54;
      return aspect >= 1 ? base : Math.min(72, base + (1 - aspect) * 30);
    }
    if (this.rcCamera === 'topdown') {
      return aspect >= 1 ? 46 : Math.min(62, 46 + (1 - aspect) * 24);
    }
    // Low chase camera
    if (aspect >= 1) return 56;
    return Math.min(74, 56 + (1 - aspect) * 30);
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
    const ambient = new THREE.AmbientLight(0xfffaf2, 0.68);
    this.ambientLight = ambient;
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfff8ee, 0x5c4f41, 0.24);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfff2dc, 1.05);
    dir.position.set(-0.95, 1.95, 1.15);
    if (!this.isSoftwareGl) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(1024, 1024);
      dir.shadow.camera.near = 0.2;
      dir.shadow.camera.far = 24;
      const d = 1.65;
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

    // Warm desk lamp local accent inside the hobby workbench shade
    this.deskLampLight = new THREE.PointLight(0xffdca0, 1.05, 4.5, 2);
    this.deskLampLight.position.set(-0.56, 0.65, -0.22);
    this.scene.add(this.deskLampLight);
  }

  private initToonFxPools() {
    const puffGeo = new THREE.IcosahedronGeometry(0.16, 1);
    const puffMat = createToonMaterial(0xf7f9fb, { twoBand: true });
    this.smokeMat = puffMat;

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
        baseScale: RC_SCALE_FACTOR,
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
      if (code === 'KeyC') {
        this.cycleRcCamera();
      }
      if (code === 'KeyG') {
        this.toggleGyro();
      }
      if (code === 'KeyP') {
        this.triggerPitRepair();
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

  private placeDriverForArena(data: RcArenaData) {
    this.driverRig.setPlacement(data.driverPos.x, data.driverPos.z, data.driverPos.rotY);
  }

  private emitTelemetry() {
    this.callbacks.onTelemetry?.({
      ...this.physics.getTelemetry(),
      pitActive: this.driverRig.mode === 'pit',
    });
  }

  private applyArenaEnvironment(data: RcArenaData) {
    this.scene.background = new THREE.Color(data.bgColor);
    this.scene.fog = new THREE.Fog(data.fogColor, data.fogNear, data.fogFar);
    this.ambientLight.intensity = data.ambientIntensity;
    this.dirLight.intensity = data.dirIntensity;
    if (this.smokeMat) {
      this.smokeMat.color.setHex(data.dustColor);
    }
  }

  private snapDriveCamera() {
    this.chaseReverseBlend = 1;
    if (this.rcCamera === 'stand') {
      this.chaseCamPos.copy(this.activeArenaData.standCamPos);
      this.chaseLookAt.copy(this.activeArenaData.standCamLookAt);
    } else if (this.rcCamera === 'topdown') {
      const pull = this.camera.aspect < 1 ? 2.6 : 0;
      this.chaseCamPos.set(this.physics.x, 8.8 + pull, this.physics.z + 6.4 + pull * 0.6);
      this.chaseLookAt.set(this.physics.x, 0.2, this.physics.z);
    } else {
      const dist = this.camera.aspect < 1 ? 2.8 : 2.55;
      const height = this.camera.aspect < 1 ? 1.08 : 1.0;
      const fwdX = -Math.sin(this.physics.heading);
      const fwdZ = -Math.cos(this.physics.heading);
      this.chaseCamPos.set(
        this.physics.x - fwdX * dist,
        height,
        this.physics.z - fwdZ * dist
      );
      this.chaseLookAt.set(
        this.physics.x + fwdX * 1.15,
        0.24,
        this.physics.z + fwdZ * 1.15
      );
    }
    this.camera.position.copy(this.chaseCamPos);
    this.camera.lookAt(this.chaseLookAt);
  }

  public setMode(nextMode: AppMode) {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.transitionActive = false;
    this.autoShowcase = false;
    this.clearFx();

    if (nextMode === 'drive') {
      this.studio.group.visible = false;
      this.track.group.visible = true;
      this.activeArenaData = this.track.setArena(this.activeArena);
      this.physics.setArena(this.activeArenaData);
      this.physics.rcCamera = this.rcCamera;
      this.applyArenaEnvironment(this.activeArenaData);

      this.controls.enabled = false;
      this.deskLampLight.intensity = 0;
      this.dirLight.color.setHex(0xffffff);
      this.camera.fov = this.getDriveFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();

      if (this.carRig) {
        this.carRig.setScaleMode('rc');
        this.carRig.root.position.set(this.physics.x, 0.40, this.physics.z);
        this.carRig.root.rotation.set(0, this.physics.heading, 0);
        this.carRig.bodyGroup.position.x = 0;
        this.carRig.setDriveMotion(0, 0, 0, 0);
      }

      this.snapDriveCamera();

      if (!this.isSoftwareGl) {
        const d = 8.5;
        this.dirLight.shadow.camera.left = -d;
        this.dirLight.shadow.camera.right = d;
        this.dirLight.shadow.camera.top = d;
        this.dirLight.shadow.camera.bottom = -d;
        this.dirLight.shadow.camera.updateProjectionMatrix();
      }

      this.audio.unlock();
      this.audio.startDrivingLoop(this.currentSpec);

      this.workbenchMechanic.cancel();
      this.placeDriverForArena(this.activeArenaData);
      this.driverRig.group.visible = true;
      this.driverRig.playDrop(this.physics.x, this.physics.z, this.physics.heading);

      this.emitTelemetry();
    } else {
      this.audio.stopDrivingLoop();
      this.workbenchMechanic.cancel();
      this.driverRig.cancel();
      this.driverRig.group.visible = false;
      this.track.group.visible = false;
      this.studio.group.visible = true;
      this.scene.background = new THREE.Color(0xe4ddd0);
      this.scene.fog = null;
      this.ambientLight.intensity = 0.68;
      this.dirLight.intensity = 1.05;
      this.dirLight.color.setHex(0xfff2dc);
      this.deskLampLight.intensity = 1.05;
      if (this.smokeMat) this.smokeMat.color.setHex(0xf7f9fb);
      this.controls.enabled = true;
      this.camera.fov = this.getGarageFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();

      this.handleClearInputs();

      if (this.carRig) {
        this.carRig.setScaleMode('rc');
        this.carRig.root.position.set(0, 0, 0);
        this.carRig.root.rotation.set(0, WORKBENCH_CAR_ROT_Y, 0);
        this.carRig.bodyGroup.position.x = 0;
        this.carRig.setDriveMotion(0, 0, 0, 0);
        this.carRig.applyFitment(this.currentConfig);
      }

      this.dirLight.position.set(-0.95, 1.95, 1.15);
      this.dirLight.target.position.set(0, 0, 0);
      if (!this.isSoftwareGl) {
        const d = 1.65;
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

  public setArena(arena: RcArenaId) {
    if (this.activeArena === arena && this.mode === 'drive') return;
    this.activeArena = arena;
    this.activeArenaData = this.track.setArena(arena);
    this.physics.setArena(this.activeArenaData);
    this.physics.rcCamera = this.rcCamera;
    this.clearFx();

    if (this.mode === 'drive') {
      this.applyArenaEnvironment(this.activeArenaData);
      this.camera.fov = this.getDriveFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();
      this.placeDriverForArena(this.activeArenaData);
      this.driverRig.group.visible = true;
      this.driverRig.playDrop(this.physics.x, this.physics.z, this.physics.heading);
      if (this.carRig) {
        this.carRig.setScaleMode('rc');
        this.carRig.root.position.set(this.physics.x, 0.40, this.physics.z);
        this.carRig.root.rotation.set(0, this.physics.heading, 0);
        this.carRig.setDriveMotion(0, 0, 0, 0);
      }
      this.snapDriveCamera();
      this.emitTelemetry();
    }
  }

  public setRcCamera(cam: RcCameraId) {
    this.rcCamera = cam;
    this.physics.rcCamera = cam;
    if (this.mode === 'drive') {
      this.camera.fov = this.getDriveFov(this.camera.aspect);
      this.camera.updateProjectionMatrix();
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
    }
  }

  public cycleRcCamera(): RcCameraId {
    const order: RcCameraId[] = ['stand', 'topdown', 'chase'];
    const next = order[(order.indexOf(this.rcCamera) + 1) % order.length];
    this.setRcCamera(next);
    return next;
  }

  public toggleGyro(): boolean {
    const next = this.physics.toggleGyro();
    if (this.mode === 'drive') {
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
    }
    return next;
  }

  public setGyro(enabled: boolean) {
    this.physics.setGyro(enabled);
    if (this.mode === 'drive') {
      this.callbacks.onTelemetry?.(this.physics.getTelemetry());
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
    this.physics.reset(false);
    this.driverRig.playDrop(this.physics.x, this.physics.z, this.physics.heading);
    if (this.carRig) {
      this.carRig.root.position.set(this.physics.x, 0.40, this.physics.z);
      this.carRig.root.rotation.set(0, this.physics.heading, 0);
      this.carRig.setDriveMotion(0, 0, 0, 0);
    }
    this.snapDriveCamera();
    this.clearFx();
    this.emitTelemetry();
  }

  public triggerPitRepair() {
    if (this.mode !== 'drive') return;
    if (this.driverRig.mode === 'drop' || this.driverRig.mode === 'pit') return;
    this.audio.unlock();
    this.driverRig.playPit(this.physics.x, this.physics.z, this.physics.heading);
    this.emitTelemetry();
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
    const prev = this.currentConfig;
    let tunePart: TunePartKind | null = null;
    let isSliderOnly = false;

    if (this.mode === 'garage' && this.hasAppliedUserBuild && this.carRig) {
      if (cfg.rimDesign !== prev.rimDesign || cfg.wheelColor !== prev.wheelColor) {
        tunePart = 'wheel';
      } else if (
        cfg.rideHeightMm !== prev.rideHeightMm ||
        cfg.camberDeg !== prev.camberDeg ||
        cfg.wheelOffsetMm !== prev.wheelOffsetMm
      ) {
        tunePart = 'wheel';
        isSliderOnly = true;
      } else if (cfg.wing !== prev.wing) {
        tunePart = 'wing';
      } else if (cfg.color !== prev.color || cfg.banner !== prev.banner) {
        tunePart = 'paint';
      } else if (
        cfg.bodyKit !== prev.bodyKit ||
        cfg.hood !== prev.hood ||
        cfg.roofSpoiler !== prev.roofSpoiler ||
        cfg.exhaust !== prev.exhaust
      ) {
        tunePart = 'body';
      }
    }

    this.currentConfig = { ...cfg };
    this.currentSpec = this.findSpec(cfg.carId);
    if (this.carRig) {
      this.carRig.applyColor(this.currentConfig.color);
      this.carRig.applyWheelColor(this.currentConfig.wheelColor);
      this.carRig.applyParts(this.currentConfig);
      this.carRig.applyFitment(this.currentConfig);

      if (tunePart) {
        const now = performance.now();
        const minGap = isSliderOnly ? 480 : 0;
        if (!isSliderOnly || this.workbenchMechanic.mode === 'idle' || now - this.lastTuneTriggerAt > minGap) {
          this.lastTuneTriggerAt = now;
          this.audio.unlock();
          this.workbenchMechanic.playTune(tunePart);
        }
      }
      this.hasAppliedUserBuild = true;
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
    const s = this.carRig.rcScale || RC_SCALE_FACTOR;
    const q = this.carRig.root.quaternion;

    for (const tip of tips) {
      const puff = this.smokePuffs.find((p) => p.life <= 0);
      if (!puff) return;
      this.tmpTipWorld.copy(tip);
      this.carRig.bodyGroup.localToWorld(this.tmpTipWorld);

      puff.life = 0.58 + Math.random() * 0.32;
      puff.maxLife = puff.life;
      puff.startScale = (0.42 + Math.random() * 0.18) * s;
      this.tmpFxVec.set((Math.random() - 0.5) * 0.05 * s, 0.02 * s, 0.08 * s).applyQuaternion(q);
      puff.mesh.position.copy(this.tmpTipWorld).add(this.tmpFxVec);
      puff.vel.set(
        (Math.random() - 0.5) * 0.42 * s,
        (0.55 + Math.random() * 0.45) * s,
        (1.45 + Math.random() * 1.15) * s
      ).applyQuaternion(q);
      puff.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      puff.mesh.scale.setScalar(puff.startScale);
      puff.mesh.visible = true;
    }
  }

  private spawnDriftSmoke(intensity: number) {
    if (!this.carRig) return;
    const s = this.carRig.rcScale;
    for (const localTire of this.carRig.rearTireLocalPositions) {
      const puff = this.smokePuffs.find((p) => p.life <= 0);
      if (!puff) return;

      this.tmpTipWorld.copy(localTire);
      this.carRig.root.localToWorld(this.tmpTipWorld);

      puff.life = 0.48 + Math.random() * 0.36;
      puff.maxLife = puff.life;
      puff.startScale = (0.55 + intensity * 0.55) * s * (0.85 + Math.random() * 0.3);
      puff.mesh.position.set(
        this.tmpTipWorld.x + (Math.random() - 0.5) * 0.06,
        0.045 + Math.random() * 0.03,
        this.tmpTipWorld.z + (Math.random() - 0.5) * 0.06
      );
      puff.vel.set(
        (Math.random() - 0.5) * 0.28,
        0.22 + Math.random() * 0.18,
        (Math.random() - 0.5) * 0.28
      );
      puff.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      puff.mesh.scale.setScalar(puff.startScale);
      puff.mesh.visible = true;
    }
  }

  private spawnFlamePop() {
    const carRig = this.carRig;
    if (!carRig) return;
    const tips = carRig.exhaustTipPositions;
    const s = carRig.rcScale || RC_SCALE_FACTOR;
    const q = carRig.root.quaternion;

    tips.forEach((tip, i) => {
      const cone = this.flameCones[i % this.flameCones.length];
      this.tmpTipWorld.copy(tip);
      carRig.bodyGroup.localToWorld(this.tmpTipWorld);
      this.tmpFxVec.set(0, 0, 0.2 * s).applyQuaternion(q);
      cone.life = 0.13 + Math.random() * 0.05;
      cone.maxLife = cone.life;
      cone.baseScale = s;
      cone.mesh.position.copy(this.tmpTipWorld).add(this.tmpFxVec);
      cone.mesh.quaternion.copy(q);
      cone.mesh.scale.set(s, s, (0.8 + Math.random() * 0.55) * s);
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
      p.mesh.scale.setScalar(Math.max(0.003, s));
      p.mesh.rotation.y += dt * 1.4;
    }

    for (const f of this.flameCones) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.mesh.visible = false; continue; }
      const norm = f.life / f.maxLife;
      const bs = f.baseScale;
      f.mesh.scale.set((0.75 + norm * 0.45) * bs, (0.75 + norm * 0.45) * bs, (0.6 + norm * 0.8) * bs);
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
    const rawInputs: DriveInputs = {
      throttle: this.keyInputs.throttle || this.touchInputs.throttle,
      brake: this.keyInputs.brake || this.touchInputs.brake,
      left: this.keyInputs.left || this.touchInputs.left,
      right: this.keyInputs.right || this.touchInputs.right,
      handbrake: this.keyInputs.handbrake || this.touchInputs.handbrake,
    };

    const actionLocked = this.driverRig.mode === 'drop' || this.driverRig.mode === 'pit';
    const merged: DriveInputs = actionLocked
      ? { throttle: false, brake: false, left: false, right: false, handbrake: false }
      : rawInputs;

    if (actionLocked) {
      if (this.driverRig.mode === 'drop') {
        this.physics.vx = 0;
        this.physics.vz = 0;
        this.physics.yawRate = 0;
      } else {
        const stopDamp = Math.exp(-9.0 * dt);
        this.physics.vx *= stopDamp;
        this.physics.vz *= stopDamp;
        this.physics.yawRate *= stopDamp;
      }
    }

    this.physics.step(dt, merged, this.currentSpec);

    const throttleAmt = merged.throttle ? 1 : merged.brake ? -0.6 : 0;
    const drvOut = this.driverRig.update(
      dt,
      this.elapsed,
      this.physics.x,
      this.physics.z,
      throttleAmt,
      this.physics.steerAngle,
      this.physics.slipAmount
    );
    if (drvOut.soundCue !== 'none') {
      this.audio.playToolSound(drvOut.soundCue);
    }

    if (this.carRig) {
      const rcScale = this.carRig.rcScale || RC_SCALE_FACTOR;
      this.carRig.root.position.set(
        this.physics.x + drvOut.carOffsetX,
        drvOut.carLiftY,
        this.physics.z + drvOut.carOffsetZ
      );
      this.carRig.root.rotation.y = this.physics.heading;
      this.carRig.bodyGroup.position.y =
        this.currentConfig.rideHeightMm / 1000 + drvOut.carBodyBounceY / rcScale;
      this.carRig.setDriveMotion(
        this.physics.steerAngle,
        this.physics.wheelSpin,
        this.physics.pitch + drvOut.carBodyPitch,
        this.physics.roll + drvOut.carBodyRoll
      );
    }

    // Track clipping zone glow feedback
    this.track.setClippingHighlight(this.physics.activeClipZoneIndex);

    // Track directional key light closely around the 1.334m RC car for crisp cel shadows!
    this.dirLight.position.set(this.physics.x - 4.2, 7.6, this.physics.z - 3.6);
    this.dirLight.target.position.set(this.physics.x, 0, this.physics.z);

    // Tire smoke / floor dust when drifting or holding handbrake
    if (this.physics.slipAmount > 0.22) {
      this.driftSmokeAccum += dt;
      if (this.driftSmokeAccum >= 0.05) {
        this.driftSmokeAccum = 0;
        this.spawnDriftSmoke(this.physics.slipAmount * 0.85);
      }
    }

    // Single-voice JDM motor/turbo spool + BOV + tire screech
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

    // Ensure OrbitControls stays strictly disabled while driving
    this.controls.enabled = false;

    // 3 Dedicated RC Car Camera Modes (tuned for exact 1 unit = 1m & 1.334m RC car!)
    if (this.rcCamera === 'stand') {
      // RC Stand View: fixed elevated vantage, smooth lookAt tracking the 1.334m S15
      const posAlpha = 1 - Math.exp(-5.0 * dt);
      const lookAlpha = 1 - Math.exp(-6.5 * dt);
      this.chaseCamPos.lerp(this.activeArenaData.standCamPos, posAlpha);
      this.camera.position.copy(this.chaseCamPos);
      this.chaseLookAt.lerp(
        this.tmpCenter.set(this.physics.x * 0.65 + this.activeArenaData.driverPos.x * 0.35, 0.45, this.physics.z * 0.72),
        lookAlpha
      );
      this.camera.lookAt(this.chaseLookAt);
    } else if (this.rcCamera === 'topdown') {
      // Top-Down / Isometric precision drift view scaled to 3:10 arena
      const pull = this.camera.aspect < 1 ? 2.6 : 0;
      const targetPos = this.tmpCenter.set(
        this.physics.x,
        8.8 + pull,
        this.physics.z + 6.4 + pull * 0.6
      );
      const alpha = 1 - Math.exp(-5.5 * dt);
      this.chaseCamPos.lerp(targetPos, alpha);
      this.camera.position.copy(this.chaseCamPos);
      this.chaseLookAt.lerp(
        this.tmpTipWorld.set(this.physics.x, 0.18, this.physics.z),
        1 - Math.exp(-7.5 * dt)
      );
      this.camera.lookAt(this.chaseLookAt);
    } else {
      // CAM: CHASE — strictly locked straight behind car heading (zero sideways drift swing!)
      // Smoothly flips to front of car looking straight back when reversing (Gear R / speed < -0.2).
      const isReversing = this.physics.gear === -1 || this.physics.forwardSpeed < -0.2;
      const targetFlipSign = isReversing ? -1 : 1;
      this.chaseReverseBlend += (targetFlipSign - this.chaseReverseBlend) * (1 - Math.exp(-5.0 * dt));

      // GLB car faces local -Z → forward vector = (-sin(h), 0, -cos(h))
      const fwdX = -Math.sin(this.physics.heading);
      const fwdZ = -Math.cos(this.physics.heading);

      const dist = this.camera.aspect < 1 ? 2.8 : 2.55; // exact 2.4–2.8 unit behind range
      const height = this.camera.aspect < 1 ? 1.08 : 1.0; // exact 0.9–1.1 unit height range

      const targetCamX = this.physics.x - fwdX * dist * this.chaseReverseBlend;
      const targetCamZ = this.physics.z - fwdZ * dist * this.chaseReverseBlend;
      const targetCamY = height;

      const alpha = 1 - Math.exp(-14.0 * dt);
      this.chaseCamPos.x = THREE.MathUtils.lerp(this.chaseCamPos.x, targetCamX, alpha);
      this.chaseCamPos.y = THREE.MathUtils.lerp(this.chaseCamPos.y, targetCamY, alpha);
      this.chaseCamPos.z = THREE.MathUtils.lerp(this.chaseCamPos.z, targetCamZ, alpha);
      this.camera.position.copy(this.chaseCamPos);

      const lookAheadDist = 1.15 * this.chaseReverseBlend;
      this.chaseLookAt.set(
        this.physics.x + fwdX * lookAheadDist,
        0.24,
        this.physics.z + fwdZ * lookAheadDist
      );
      this.camera.lookAt(this.chaseLookAt);
    }

    // Send throttled HUD telemetry (~20 Hz)
    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.05) {
      this.telemetryAccum = 0;
      this.emitTelemetry();
    }
  }

  private updateGarageCamera(dt: number) {
    if (this.transitionActive) {
      const alpha = 1 - Math.exp(-6.0 * dt);
      this.camera.position.lerp(this.goalPos, alpha);
      this.controls.target.lerp(this.goalTarget, alpha);
      if (
        this.camera.position.distanceTo(this.goalPos) < 0.005 &&
        this.controls.target.distanceTo(this.goalTarget) < 0.005
      ) {
        this.camera.position.copy(this.goalPos);
        this.controls.target.copy(this.goalTarget);
        this.transitionActive = false;
      }
    } else if (this.autoShowcase) {
      this.showcaseAngle += dt * 0.34;
      const swayAz = Math.sin(this.showcaseAngle) * 1.08;
      const radius = 1.98;
      this.controls.target.lerp(this.tmpCenter.set(0, 0.16, -0.02), 1 - Math.exp(-4 * dt));
      this.camera.position.x = Math.sin(swayAz) * radius;
      this.camera.position.z = Math.cos(swayAz) * radius;
      this.camera.position.y = THREE.MathUtils.lerp(
        this.camera.position.y,
        0.64,
        1 - Math.exp(-3 * dt)
      );
    }

    this.controls.update();
    if (this.camera.position.y < 0.09) this.camera.position.y = 0.09;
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
    if (!this.mirrorElement || !this.carRig || this.rcCamera === 'topdown') return;
    const rect = this.mirrorElement.getBoundingClientRect();
    if (rect.width < 16 || rect.height < 12) return;

    // GLB faces -Z → straight backward vector is (+sin(h), +cos(h))
    const backX = Math.sin(this.physics.heading);
    const backZ = Math.cos(this.physics.heading);
    this.mirrorCamPos.set(
      this.physics.x + backX * 0.72,
      0.46,
      this.physics.z + backZ * 0.72
    );
    this.mirrorLookAt.set(
      this.physics.x + backX * 14,
      0.34,
      this.physics.z + backZ * 14
    );

    const mirrorAspect = rect.width / rect.height;
    if (Math.abs(this.mirrorCamera.aspect - mirrorAspect) > 0.02) {
      this.mirrorCamera.aspect = mirrorAspect;
      this.mirrorCamera.updateProjectionMatrix();
    }
    this.mirrorCamera.position.copy(this.mirrorCamPos);
    this.mirrorCamera.lookAt(this.mirrorLookAt);

    // 1. Render scene rearward into compact mirror WebGLRenderTarget (always clears with scene bg!)
    this.renderer.getClearColor(this.tmpClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    if (this.scene.background instanceof THREE.Color) {
      this.renderer.setClearColor(this.scene.background, 1);
    }
    this.renderer.setRenderTarget(this.mirrorTarget);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.mirrorCamera);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(this.tmpClearColor, prevClearAlpha);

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
      const mechOut = this.workbenchMechanic.update(dt);
      if (mechOut.soundCue !== 'none') {
        this.audio.playToolSound(mechOut.soundCue);
      }
      if (this.carRig && this.revTimer <= 0) {
        const rcScale = this.carRig.rcScale || RC_SCALE_FACTOR;
        this.carRig.bodyGroup.position.y =
          this.currentConfig.rideHeightMm / 1000 + mechOut.carBodyBounceY / rcScale;
        this.carRig.bodyGroup.rotation.x = mechOut.carBodyPitch;
        this.carRig.bodyGroup.rotation.z = mechOut.carBodyRoll;
      }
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
    this.workbenchMechanic.dispose();
    this.driverRig.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
