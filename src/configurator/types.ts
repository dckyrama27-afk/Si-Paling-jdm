export type CarId = 's15' | 'r34' | 'rx7' | 'r33' | 'eg9' | 'cx7';
export type BodyKitId = 'stock' | 'street' | 'vertex' | 'widebody' | 'pandem' | 'track';
export type RimId = 'stock' | 'te37' | 'bbs' | 'meister' | 'turbofan';
export type WingId = 'stock' | 'wingless' | 'ducktail' | 'gtwing' | 'chassis';
export type HoodId = 'stock' | 'vented' | 'scoop';
export type RoofSpoilerId = 'none' | 'visor';
export type ExhaustId = 'stock' | 'blast' | 'dualblast' | 'titanium';
export type BannerId = 'none' | 'frgarage' | 'midnight';
export type CameraPresetId = 'hero' | 'fitment' | 'rear' | 'top';
export type AppMode = 'garage' | 'drive';
export type TransmissionMode = 'AT' | 'MT';
export type RcArenaId = 'indoor' | 'carpet';
export type RcCameraId = 'stand' | 'topdown' | 'chase';

/** Real-world metric scale constants (1 Three.js unit = 1 meter). */
export const REAL_HUMAN_HEIGHT = 1.70;
export const REAL_S15_LENGTH = 4.445;
export const REAL_S15_WIDTH = 1.695;
export const REAL_S15_HEIGHT = 1.285;
export const RC_SCALE_FACTOR = 0.3; // 3:10 RC scale
export const RC_CAR_LENGTH = REAL_S15_LENGTH * RC_SCALE_FACTOR; // 1.3335 m (~1.334 unit)
export const RC_CAR_WIDTH = REAL_S15_WIDTH * RC_SCALE_FACTOR;   // 0.5085 m (~0.509 unit)
export const RC_CAR_HEIGHT = REAL_S15_HEIGHT * RC_SCALE_FACTOR; // 0.3855 m (~0.386 unit)

export interface StatDelta {
  power: number;
  angle: number;
  grip: number;
  style: number;
}

export interface PartSpec<T extends string> {
  id: T;
  categoryLabel: string;
  name: string;
  shortLabel: string;
  description: string;
  delta: StatDelta;
}

export interface CarModelSpec {
  id: CarId;
  name: string;
  code: string;
  year: string;
  engineCode: string;
  engineFamily: 'rb26' | '13b' | 'sr20' | 'vtec' | 'mzr';
  paintName: string;
  defaultColor: string;
  baseStats: StatDelta;
}

export interface BuildConfig {
  carId: CarId;
  color: string;
  bodyKit: BodyKitId;
  hood: HoodId;
  roofSpoiler: RoofSpoilerId;
  rimDesign: RimId;
  wheelColor: string;
  wing: WingId;
  exhaust: ExhaustId;
  banner: BannerId;
  rideHeightMm: number;   // -50 .. +20
  camberDeg: number;      // 0 .. -15
  wheelOffsetMm: number;  // -15 .. +35
}

export interface DriveTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  transmission: TransmissionMode;
  redline: boolean;
  limiterActive: boolean;
  drifting: boolean;
  slipDeg: number;
  arena: RcArenaId;
  rcCamera: RcCameraId;
  gyroEnabled: boolean;
  driftScore: number;
  liveDriftPoints: number;
  comboMultiplier: number;
  inClippingZone: boolean;
  lap: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  pitActive?: boolean;
}

export const QUICK_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Clean White', hex: '#f0f0f0' },
  { name: 'Bayside Blue', hex: '#2b6fd4' },
  { name: 'Comp Yellow', hex: '#f0c419' },
  { name: 'Midnight Purple', hex: '#573b78' },
  { name: 'Olive Green', hex: '#5b7059' },
  { name: 'Soul Red', hex: '#b02930' },
  { name: 'Sakura Pink', hex: '#e89bb0' },
  { name: 'Mint Pastel', hex: '#78d4a0' },
];

export const WHEEL_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Putih', hex: '#f0f2f4' },
  { name: 'Hitam', hex: '#1e2128' },
  { name: 'Bronze', hex: '#8c6a43' },
  { name: 'Silver', hex: '#bcc4ce' },
  { name: 'Gold', hex: '#d4a63a' },
];

export const CAR_CATALOG: CarModelSpec[] = [
  {
    id: 's15',
    name: 'Nissan Silvia',
    code: 'S15',
    year: '2000',
    engineCode: 'SR20DET Turbo I4',
    engineFamily: 'sr20',
    paintName: 'Pearl White',
    defaultColor: '#f0f0f0',
    baseStats: { power: 68, angle: 84, grip: 72, style: 84 },
  },
  {
    id: 'r34',
    name: 'Skyline GT-R',
    code: 'R34',
    year: '1999',
    engineCode: 'RB26DETT Twin-Turbo',
    engineFamily: 'rb26',
    paintName: 'Bayside Blue',
    defaultColor: '#2b6fd4',
    baseStats: { power: 78, angle: 66, grip: 78, style: 84 },
  },
  {
    id: 'rx7',
    name: 'Mazda RX-7',
    code: 'FD3S',
    year: '1996',
    engineCode: '13B-REW Twin-Rotor',
    engineFamily: '13b',
    paintName: 'Competition Yellow',
    defaultColor: '#f0c419',
    baseStats: { power: 72, angle: 82, grip: 76, style: 86 },
  },
  {
    id: 'eg9',
    name: 'Civic Genio',
    code: 'EG9',
    year: '1993',
    engineCode: 'B16A DOHC VTEC',
    engineFamily: 'vtec',
    paintName: 'Olive Green',
    defaultColor: '#5b7059',
    baseStats: { power: 62, angle: 74, grip: 78, style: 78 },
  },
];

export const BODY_KIT_PARTS: PartSpec<BodyKitId>[] = [
  {
    id: 'stock',
    categoryLabel: 'Bodykit',
    name: 'Stock / Clean',
    shortLabel: 'Stock / Clean',
    description: 'Bodi bersih asli Nissan Silvia S15 tanpa tambahan aero.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'street',
    categoryLabel: 'Bodykit',
    name: 'Street / BN Sports',
    shortLabel: 'Street / BN Sports',
    description: 'Front lip melengkung tipis, side skirt presisi & rear apron rapat bodi.',
    delta: { power: 2, angle: 6, grip: 6, style: 11 },
  },
  {
    id: 'vertex',
    categoryLabel: 'Bodykit',
    name: 'Vertex Ridge',
    shortLabel: 'Vertex Ridge',
    description: 'Lip depan berundak dagu aero, side skirt ber-winglet & spats sudut belakang.',
    delta: { power: 2, angle: 8, grip: 8, style: 13 },
  },
  {
    id: 'widebody',
    categoryLabel: 'Bodykit',
    name: 'Widebody / Rocket Bunny',
    shortLabel: 'Widebody / Rocket Bunny',
    description: 'Overfender baut pas radius asli, splitter + canard aman lampu & diffuser.',
    delta: { power: 4, angle: 10, grip: 12, style: 16 },
  },
  {
    id: 'pandem',
    categoryLabel: 'Bodykit',
    name: 'Pandem / Street Boss',
    shortLabel: 'Pandem / Street Boss',
    description: 'Overfender GT ekstra lebar berventilasi, double splitter & diffuser kotak.',
    delta: { power: 4, angle: 11, grip: 14, style: 18 },
  },
  {
    id: 'track',
    categoryLabel: 'Bodykit',
    name: 'Track / Time Attack',
    shortLabel: 'Track / Time Attack',
    description: 'Splitter karbon panjang + rod baja presisi, skirt flat endplate & diffuser 6-sirip.',
    delta: { power: 3, angle: 8, grip: 16, style: 15 },
  },
];

export const RIM_PARTS: PartSpec<RimId>[] = [
  {
    id: 'stock',
    categoryLabel: 'Desain Velg',
    name: 'Stock / Bawaan',
    shortLabel: 'Stock / Bawaan',
    description: 'Velg asli bawaan model Nissan Silvia S15.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'te37',
    categoryLabel: 'Desain Velg',
    name: 'TE37 6-Spoke',
    shortLabel: 'TE37 6-Spoke',
    description: 'Velg palang 6 tebal dan sporty dengan bibir cekung legendaris.',
    delta: { power: 2, angle: 6, grip: 8, style: 12 },
  },
  {
    id: 'bbs',
    categoryLabel: 'Desain Velg',
    name: 'BBS Mesh',
    shortLabel: 'BBS Mesh',
    description: 'Jaring multi-spoke Y klasik dengan center cap hex.',
    delta: { power: 1, angle: 4, grip: 7, style: 13 },
  },
  {
    id: 'meister',
    categoryLabel: 'Desain Velg',
    name: 'Work Meister 5-Spoke',
    shortLabel: 'Work Meister 5-Spoke',
    description: 'Palang 5 deep-dish celong lebar ikonik untuk stance & drift.',
    delta: { power: 0, angle: 6, grip: 6, style: 15 },
  },
  {
    id: 'turbofan',
    categoryLabel: 'Desain Velg',
    name: 'Turbofan',
    shortLabel: 'Turbofan',
    description: 'Cover velg rata aerodinamis retro dengan sirip pendingin rem.',
    delta: { power: 1, angle: 3, grip: 10, style: 14 },
  },
];

export const WING_PARTS: PartSpec<WingId>[] = [
  {
    id: 'stock',
    categoryLabel: 'Wing & Spoiler',
    name: 'Stock / Bawaan',
    shortLabel: 'Stock / Bawaan',
    description: 'Spoiler standar bawaan Nissan Silvia S15.',
    delta: { power: 0, angle: 2, grip: 5, style: 5 },
  },
  {
    id: 'wingless',
    categoryLabel: 'Wing & Spoiler',
    name: 'Wingless',
    shortLabel: 'Wingless',
    description: 'Bagasi belakang polos bersih tanpa sayap.',
    delta: { power: 1, angle: 4, grip: 0, style: 6 },
  },
  {
    id: 'ducktail',
    categoryLabel: 'Wing & Spoiler',
    name: 'Ducktail',
    shortLabel: 'Ducktail',
    description: 'Spoiler bibir melengkung sewarna bodi.',
    delta: { power: 1, angle: 5, grip: 4, style: 10 },
  },
  {
    id: 'gtwing',
    categoryLabel: 'Wing & Spoiler',
    name: 'Big GT Wing',
    shortLabel: 'Big GT Wing',
    description: 'Sayap GT karbon lebar dengan tiang penyangga aluminium tinggi.',
    delta: { power: 0, angle: 4, grip: 14, style: 14 },
  },
  {
    id: 'chassis',
    categoryLabel: 'Wing & Spoiler',
    name: 'Chassis Mount Wing',
    shortLabel: 'Chassis Mount Wing',
    description: 'Sayap balap ekstra lebar dengan bracket turun langsung ke bumper belakang.',
    delta: { power: 0, angle: 6, grip: 17, style: 16 },
  },
];

export const HOOD_PARTS: PartSpec<HoodId>[] = [
  {
    id: 'stock',
    categoryLabel: 'Kap Mesin',
    name: 'Stock Hood',
    shortLabel: 'Stock',
    description: 'Kap mesin standar S15.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'vented',
    categoryLabel: 'Kap Mesin',
    name: 'Vented Carbon',
    shortLabel: 'Vented Carbon',
    description: 'Kisi pembuangan panas karbon mengikuti sudut asli kap S15.',
    delta: { power: 3, angle: 2, grip: 3, style: 9 },
  },
  {
    id: 'scoop',
    categoryLabel: 'Kap Mesin',
    name: 'GT Intake Scoop',
    shortLabel: 'GT Scoop',
    description: 'Air scoop turbo karbon rapat permukaan kap depan.',
    delta: { power: 5, angle: 2, grip: 2, style: 10 },
  },
];

export const ROOF_SPOILER_PARTS: PartSpec<RoofSpoilerId>[] = [
  {
    id: 'none',
    categoryLabel: 'Roof Spoiler',
    name: 'Clean Roof',
    shortLabel: 'Polos',
    description: 'Atap belakang polos bersih.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'visor',
    categoryLabel: 'Roof Spoiler',
    name: 'Rear Window Visor',
    shortLabel: 'Visor Atap',
    description: 'Roof spoiler melengkung presisi di tepi atas kaca belakang.',
    delta: { power: 0, angle: 2, grip: 4, style: 8 },
  },
];

export const EXHAUST_PARTS: PartSpec<ExhaustId>[] = [
  {
    id: 'stock',
    categoryLabel: 'Knalpot',
    name: 'Stock',
    shortLabel: 'Stock',
    description: 'Knalpot bawaan model S15.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'blast',
    categoryLabel: 'Knalpot',
    name: 'Single Blast Pipe',
    shortLabel: 'Single Blast',
    description: 'Pipa drift tunggal di lubang kiri bumper.',
    delta: { power: 6, angle: 3, grip: 0, style: 11 },
  },
  {
    id: 'dualblast',
    categoryLabel: 'Knalpot',
    name: 'Dual Blast Pipe',
    shortLabel: 'Dual Blast',
    description: 'Sepasang pipa drift kembar pas di dua lubang knalpot S15.',
    delta: { power: 8, angle: 4, grip: 0, style: 14 },
  },
  {
    id: 'titanium',
    categoryLabel: 'Knalpot',
    name: 'Titanium Burnt Tip',
    shortLabel: 'Titanium Tip',
    description: 'Muffler besar ujung biru-ungu bakar.',
    delta: { power: 7, angle: 2, grip: 0, style: 13 },
  },
];

export const BANNER_PARTS: PartSpec<BannerId>[] = [
  {
    id: 'none',
    categoryLabel: 'Stiker Kaca',
    name: 'Clean Glass',
    shortLabel: 'Clean Glass',
    description: 'Kaca depan polos.',
    delta: { power: 0, angle: 0, grip: 0, style: 0 },
  },
  {
    id: 'frgarage',
    categoryLabel: 'Stiker Kaca',
    name: 'Si Paling JDM',
    shortLabel: 'Si Paling JDM',
    description: 'Sunstrip SI PALING JDM aksen mint.',
    delta: { power: 0, angle: 2, grip: 0, style: 6 },
  },
  {
    id: 'midnight',
    categoryLabel: 'Stiker Kaca',
    name: 'Midnight Drift',
    shortLabel: 'Midnight Drift',
    description: 'Sunstrip balap malam Tokyo.',
    delta: { power: 0, angle: 2, grip: 0, style: 8 },
  },
];

export const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'hero', label: 'Hero' },
  { id: 'fitment', label: 'Fitment' },
  { id: 'rear', label: 'Rear' },
  { id: 'top', label: 'Top' },
];

export const RC_ARENAS: Array<{ id: RcArenaId; label: string }> = [
  { id: 'indoor', label: 'Keramik' },
  { id: 'carpet', label: 'Karpet RC' },
];

export const RC_CAMERAS: Array<{ id: RcCameraId; label: string }> = [
  { id: 'stand', label: 'Stand' },
  { id: 'topdown', label: 'Top' },
  { id: 'chase', label: 'Chase' },
];

