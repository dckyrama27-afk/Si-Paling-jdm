import type { RcArenaData } from './track';
import {
  RC_CAR_LENGTH,
  RC_SCALE_FACTOR,
  type CarModelSpec,
  type DriveTelemetry,
  type RcArenaId,
  type RcCameraId,
  type TransmissionMode,
} from './types';

export interface DriveInputs {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

export const GEAR_RATIOS = [3.62, 2.19, 1.54, 1.21, 1.0, 0.84]; // 1..6
export const REVERSE_RATIO = -3.3;
export const FINAL_DRIVE = 4.1;
export const IDLE_RPM = 950;
export const REDLINE_RPM = 7500;
export const LIMITER_RPM = 8000;
// Scaled 3:10 RC tire radius (0.308 m * 0.3 = 0.0924 m)
export const WHEEL_RADIUS = 0.308 * RC_SCALE_FACTOR;

const CAR_COLLISION_RADIUS = 0.50; // proportional to 1.334m × 0.509m chassis
const REAR_BUMPER_OFFSET = RC_CAR_LENGTH * 0.44; // ~0.587 m behind center
const COMBO_GRACE_SEC = 1.65;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 3:10 RC Brushless Drift Physics & Scoring Engine (`1 unit = 1 meter`).
 * Coordinates match the GLB car: car faces local -Z!
 * Heading = 0 means facing -Z (forward vector = (-sin(h), -cos(h))).
 */
export class DriftPhysics {
  public x = 8.4;
  public z = 2.8;
  public heading = 0; // radians, 0 = facing -Z
  public vx = 0;      // world m/s
  public vz = 0;      // world m/s
  public forwardSpeed = 0; // signed forward speed (world m/s)
  public yawRate = 0; // rad/s

  // Visual outputs
  public steerAngle = 0;
  public wheelSpin = 0;
  public pitch = 0;
  public pitchVel = 0;
  public roll = 0;
  public rollVel = 0;

  // Powertrain & RC controls
  public transmission: TransmissionMode = 'AT';
  public gear = 1; // -1 = R, 0 = N, 1..6
  public rpm = IDLE_RPM;
  public limiterActive = false;
  public slipAmount = 0;
  public slipDeg = 0;
  public speedKmh = 0;
  public gyroEnabled = true;

  // Scoring, Clipping Zone & Lap State
  public driftScore = 0;
  public liveDriftPoints = 0;
  public comboMultiplier = 1;
  public inClippingZone = false;
  public activeClipZoneIndex = -1;
  public lap = 1;
  public lapTimeMs = 0;
  public bestLapMs: number | null = null;

  // Metadata synced to telemetry
  public arenaId: RcArenaId = 'indoor';
  public rcCamera: RcCameraId = 'stand';

  private arena: RcArenaData | null = null;
  private limiterCutTimer = 0;
  private shiftCooldown = 0;
  private lastForwardSpeed = 0;
  private comboGraceTimer = 0;
  private clipBonusCooldown = 0;
  private lastClipZoneHit = -1;
  private nextCheckpoint = 0;
  private prevZ = 2.8;
  private lapStarted = false;

  public setArena(data: RcArenaData) {
    this.arena = data;
    this.arenaId = data.id;
    this.reset(true);
  }

  public setGyro(enabled: boolean) {
    this.gyroEnabled = enabled;
  }

  public toggleGyro(): boolean {
    this.gyroEnabled = !this.gyroEnabled;
    return this.gyroEnabled;
  }

  public reset(resetScores = false) {
    const sp = this.arena?.spawn ?? { x: 8.4, z: 2.8, heading: 0 };
    this.x = sp.x;
    this.z = sp.z;
    this.prevZ = sp.z;
    this.heading = sp.heading;
    this.vx = 0;
    this.vz = 0;
    this.forwardSpeed = 0;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollVel = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.limiterActive = false;
    this.slipAmount = 0;
    this.slipDeg = 0;
    this.speedKmh = 0;
    this.shiftCooldown = 0;
    this.lastForwardSpeed = 0;
    this.liveDriftPoints = 0;
    this.comboMultiplier = 1;
    this.comboGraceTimer = 0;
    this.inClippingZone = false;
    this.activeClipZoneIndex = -1;
    this.clipBonusCooldown = 0;
    this.lastClipZoneHit = -1;
    this.nextCheckpoint = 0;
    this.lapTimeMs = 0;
    this.lapStarted = false;

    if (resetScores) {
      this.driftScore = 0;
      this.lap = 1;
      this.bestLapMs = null;
    }
  }

  public setTransmission(mode: TransmissionMode) {
    this.transmission = mode;
    if (mode === 'AT' && this.gear === 0) {
      this.gear = 1;
    }
  }

  public upshift() {
    if (this.gear < 6 && this.shiftCooldown <= 0) {
      this.gear = this.gear === -1 ? 0 : this.gear === 0 ? 1 : this.gear + 1;
      this.shiftCooldown = 0.12;
    }
  }

  public downshift() {
    if (this.gear > -1 && this.shiftCooldown <= 0) {
      this.gear = this.gear === 1 ? 0 : this.gear === 0 ? -1 : this.gear - 1;
      this.shiftCooldown = 0.12;
    }
  }

  /**
   * Scaled brushless RC torque curve for 3:10 chassis mass.
   */
  private getEngineTorque(rpm: number, spec: CarModelSpec): number {
    const basePeak = 104 + (spec.baseStats.power - 65) * 1.4;
    if (rpm < 1500) return basePeak * 0.80;
    if (rpm < 4200) {
      const t = (rpm - 1500) / 2700;
      return basePeak * (0.80 + t * 0.22);
    }
    if (rpm <= 6400) return basePeak * 1.04;
    if (rpm <= 7800) {
      const t = (rpm - 6400) / 1400;
      return basePeak * (1.04 - t * 0.20);
    }
    return basePeak * 0.62;
  }

  private resolveCollisions() {
    if (!this.arena) return;
    const { bounds, colliders } = this.arena;

    // Room perimeter walls (bouncy soft cushion)
    if (this.x > bounds.maxX) {
      this.x = bounds.maxX;
      if (this.vx > 0) this.vx *= -0.35;
    }
    if (this.x < bounds.minX) {
      this.x = bounds.minX;
      if (this.vx < 0) this.vx *= -0.35;
    }
    if (this.z > bounds.maxZ) {
      this.z = bounds.maxZ;
      if (this.vz > 0) this.vz *= -0.35;
    }
    if (this.z < bounds.minZ) {
      this.z = bounds.minZ;
      if (this.vz < 0) this.vz *= -0.35;
    }

    // Cardboard boxes, table/chair legs, soda cans, bottles, mini cones, tire stacks, driver
    for (const c of colliders) {
      if (c.kind === 'circle') {
        const minD = (c.r ?? 0.2) + CAR_COLLISION_RADIUS;
        const dx = this.x - c.x;
        const dz = this.z - c.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const push = minD - d;
          this.x += nx * push;
          this.z += nz * push;
          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) {
            this.vx -= 1.38 * vn * nx;
            this.vz -= 1.38 * vn * nz;
            this.vx *= 0.85;
            this.vz *= 0.85;
          }
        }
      } else {
        const hx = (c.hx ?? 0.3) + CAR_COLLISION_RADIUS * 0.72;
        const hz = (c.hz ?? 0.3) + CAR_COLLISION_RADIUS * 0.72;
        const dx = this.x - c.x;
        const dz = this.z - c.z;
        const ox = hx - Math.abs(dx);
        const oz = hz - Math.abs(dz);
        if (ox > 0 && oz > 0) {
          if (ox < oz) {
            const sign = dx >= 0 ? 1 : -1;
            this.x += sign * ox;
            if (this.vx * sign < 0) this.vx *= -0.38;
            this.vz *= 0.84;
          } else {
            const sign = dz >= 0 ? 1 : -1;
            this.z += sign * oz;
            if (this.vz * sign < 0) this.vz *= -0.38;
            this.vx *= 0.84;
          }
        }
      }
    }
  }

  private updateScoringAndLaps(dt: number, fwdSpeed: number, absLat: number, speedMs: number) {
    if (!this.arena) return;
    if (this.clipBonusCooldown > 0) this.clipBonusCooldown -= dt;

    if (!this.lapStarted && speedMs > 0.65) {
      this.lapStarted = true;
    }
    if (this.lapStarted) {
      this.lapTimeMs += dt * 1000;
    }

    const cps = this.arena.checkpoints;
    if (this.nextCheckpoint < cps.length) {
      const cp = cps[this.nextCheckpoint];
      const dx = this.x - cp.x;
      const dz = this.z - cp.z;
      if (dx * dx + dz * dz <= cp.radius * cp.radius) {
        this.nextCheckpoint++;
      }
    }

    const fl = this.arena.finishLine;
    const crossedFinish =
      this.prevZ > fl.z &&
      this.z <= fl.z &&
      Math.abs(this.x - fl.x) <= fl.halfWidth &&
      fwdSpeed > 0.15;
    if (crossedFinish && this.nextCheckpoint >= cps.length) {
      if (this.lapTimeMs > 2500) {
        if (this.bestLapMs === null || this.lapTimeMs < this.bestLapMs) {
          this.bestLapMs = Math.round(this.lapTimeMs);
        }
      }
      this.lap++;
      this.lapTimeMs = 0;
      this.nextCheckpoint = 0;
      if (this.liveDriftPoints > 0) {
        this.driftScore += Math.round(this.liveDriftPoints * this.comboMultiplier);
        this.liveDriftPoints = 0;
        this.comboMultiplier = 1;
      }
    }
    this.prevZ = this.z;

    // Rear bumper position for authentic RC Clipping Zone sweep (scaled 3:10)
    const rearX = this.x + Math.sin(this.heading) * REAR_BUMPER_OFFSET;
    const rearZ = this.z + Math.cos(this.heading) * REAR_BUMPER_OFFSET;
    let foundZone = -1;
    for (let i = 0; i < this.arena.clippingZones.length; i++) {
      const cz = this.arena.clippingZones[i];
      const dx = rearX - cz.x;
      const dz = rearZ - cz.z;
      if (dx * dx + dz * dz <= cz.radius * cz.radius) {
        foundZone = i;
        break;
      }
    }
    this.activeClipZoneIndex = foundZone;
    const scaleSpeed = speedMs / RC_SCALE_FACTOR;
    const isSliding = this.slipDeg >= 10 && scaleSpeed > 3.2 && absLat / RC_SCALE_FACTOR > 1.25;
    this.inClippingZone = foundZone >= 0 && isSliding;

    if (isSliding) {
      this.comboGraceTimer = COMBO_GRACE_SEC;
      const basePts = (this.slipDeg * 1.65 + scaleSpeed * 2.4) * dt;
      const zoneFactor = this.inClippingZone ? 2.2 : 1.0;
      this.liveDriftPoints += basePts * zoneFactor;

      if (this.inClippingZone && (this.clipBonusCooldown <= 0 || this.lastClipZoneHit !== foundZone)) {
        this.comboMultiplier = Math.min(8, this.comboMultiplier + 1);
        this.liveDriftPoints += 120;
        this.clipBonusCooldown = 2.0;
        this.lastClipZoneHit = foundZone;
      }
    } else if (this.liveDriftPoints > 0) {
      this.comboGraceTimer -= dt;
      if (this.comboGraceTimer <= 0) {
        this.driftScore += Math.round(this.liveDriftPoints * this.comboMultiplier);
        this.liveDriftPoints = 0;
        this.comboMultiplier = 1;
        this.lastClipZoneHit = -1;
      }
    }
  }

  public step(dt: number, input: DriveInputs, spec: CarModelSpec) {
    const clampedDt = Math.min(dt, 0.04);
    if (this.shiftCooldown > 0) this.shiftCooldown -= clampedDt;

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    let fwdSpeed = this.vx * fwdX + this.vz * fwdZ;
    let latSpeed = this.vx * rightX + this.vz * rightZ;
    const absFwd = Math.abs(fwdSpeed);
    const speedMs = Math.hypot(this.vx, this.vz);
    // Display realistic scale km/h on HUD matching 3:10 physical speed (8.4 m/s ≈ 101 scale km/h)
    this.speedKmh = (speedMs / RC_SCALE_FACTOR) * 3.6;

    // Responsive RC drift steering rack
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const scaleSpeed = speedMs / RC_SCALE_FACTOR;
    const maxSteer = 0.72 - Math.min(0.20, scaleSpeed * 0.004);
    const targetSteer = steerInput * maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-16.5 * clampedDt));

    // AT Reverse / Drive auto-switch
    if (this.transmission === 'AT') {
      if (this.gear >= 1 && input.brake && !input.throttle && fwdSpeed < 0.24) {
        this.gear = -1;
      } else if (this.gear === -1 && input.throttle && !input.brake && fwdSpeed > -0.24) {
        this.gear = 1;
      }
    }

    const isNeutral = this.gear === 0;
    const isReverse = this.gear === -1;
    const gearRatio = isNeutral ? 0 : isReverse ? REVERSE_RATIO : GEAR_RATIOS[this.gear - 1];

    // Motor RPM response (using real scaled wheel radius!)
    const wheelOmega = absFwd / WHEEL_RADIUS;
    const wheelRpm = (wheelOmega * 60) / (Math.PI * 2);
    const clutchRpm = wheelRpm * Math.abs(gearRatio) * FINAL_DRIVE * 1.15;

    const throttlePedal = isReverse ? (input.brake ? 1 : 0) : (input.throttle ? 1 : 0);
    const brakePedal = isReverse ? (input.throttle ? 1 : 0) : (input.brake ? 1 : 0);

    let desiredRpm = IDLE_RPM;
    if (isNeutral || input.handbrake) {
      desiredRpm = throttlePedal > 0 ? LIMITER_RPM + 120 : IDLE_RPM;
    } else {
      const launchRpm = throttlePedal > 0 ? Math.max(3200, clutchRpm) : IDLE_RPM;
      desiredRpm = Math.max(IDLE_RPM, scaleSpeed < 4.5 ? Math.max(clutchRpm, launchRpm * 0.9) : clutchRpm);
    }

    const rpmLerpRate = throttlePedal > 0 ? 13.5 : 6.0;
    this.rpm += (desiredRpm - this.rpm) * (1 - Math.exp(-rpmLerpRate * clampedDt));

    if (this.rpm >= LIMITER_RPM - 35 && throttlePedal > 0) {
      this.limiterCutTimer += clampedDt;
      if (this.limiterCutTimer > 0.055) {
        this.limiterCutTimer = 0;
        this.limiterActive = !this.limiterActive;
        if (this.limiterActive) this.rpm = LIMITER_RPM - 360;
      }
    } else {
      this.limiterActive = false;
      this.limiterCutTimer = 0;
    }
    this.rpm = clamp(this.rpm, IDLE_RPM * 0.92, LIMITER_RPM + 40);

    if (this.transmission === 'AT' && !isReverse && this.shiftCooldown <= 0) {
      if (this.rpm >= 6800 && this.gear < 6 && throttlePedal > 0) {
        this.gear++;
        this.shiftCooldown = 0.24;
      } else if (this.rpm <= 2600 && this.gear > 1) {
        this.gear--;
        this.shiftCooldown = 0.22;
      }
    }

    // Mass & forces scaled proportionally to 3:10 RC arena
    const mass = 312 * RC_SCALE_FACTOR; // effective scaled chassis mass
    let driveForce = 0;
    if (!isNeutral && throttlePedal > 0 && !this.limiterActive) {
      const torque = this.getEngineTorque(this.rpm, spec);
      const wheelForce = (torque * Math.abs(gearRatio) * FINAL_DRIVE * 0.125) / WHEEL_RADIUS;
      driveForce = (isReverse ? -1 : 1) * wheelForce * throttlePedal;
    }

    // Balanced scaled acceleration so 0->8.0 m/s (~96 scale km/h) feels brisk & thrilling
    const maxScaleAccel = isReverse ? 6.0 : 10.6;
    const rawAccel = clamp(driveForce / mass, -maxScaleAccel, maxScaleAccel);
    const dragAccel = 0.055 * fwdSpeed * Math.abs(fwdSpeed);
    const rollingAccel = fwdSpeed * 0.18;
    let brakeAccel = 0;
    if (brakePedal > 0) {
      const dir = Math.abs(fwdSpeed) > 0.08 ? Math.sign(fwdSpeed) : 0;
      brakeAccel = -dir * 13.5 * brakePedal;
    }
    const hbDecel = input.handbrake ? -Math.sign(fwdSpeed) * Math.min(Math.abs(fwdSpeed) * 1.4, 5.4) : 0;

    const netFwdAccel = rawAccel - dragAccel - rollingAccel + brakeAccel + hbDecel;
    fwdSpeed += netFwdAccel * clampedDt;
    // Physical world speed: max 8.6 m/s forward (~103 scale km/h), -4.0 m/s reverse
    fwdSpeed = clamp(fwdSpeed, -4.0, 8.6);
    if (brakePedal > 0 && Math.abs(fwdSpeed) < 0.06 && throttlePedal === 0) {
      fwdSpeed = 0;
    }
    this.forwardSpeed = fwdSpeed;

    // RC Slip-Angle Drift Model + Gyro Drift Assist
    const isIndoorCeramic = this.arenaId === 'indoor';
    const baseGrip = isIndoorCeramic ? 3.8 : 4.4;
    const lateralGrip = input.handbrake
      ? 1.15
      : throttlePedal > 0 && (Math.abs(steerInput) > 0.25 || Math.abs(latSpeed) / RC_SCALE_FACTOR > 2.0)
        ? (isIndoorCeramic ? 1.75 : 2.15)
        : baseGrip;

    const speedFactor = Math.min(1, scaleSpeed / 3.8);
    const fwdSign = fwdSpeed >= -0.06 ? 1 : -1;
    const rawSlipSigned = Math.atan2(latSpeed, Math.max(0.36, Math.abs(fwdSpeed)));

    let targetYawRate = steerInput * speedFactor * 3.15 * fwdSign * (input.handbrake ? 1.50 : 1.15);

    if (this.gyroEnabled) {
      const spinDamp = clamp(rawSlipSigned * 2.15, -1.65, 1.65);
      if (Math.abs(rawSlipSigned) > 0.18 && fwdSpeed > 0.6) {
        const overAngle = Math.max(0, Math.abs(rawSlipSigned) - 0.85);
        targetYawRate -= Math.sign(rawSlipSigned) * (overAngle * 3.8 + spinDamp * 0.25);
      }
      this.yawRate += (targetYawRate - this.yawRate) * (1 - Math.exp(-10.5 * clampedDt));
    } else {
      const rawKick = throttlePedal > 0 && Math.abs(latSpeed) / RC_SCALE_FACTOR > 1.8 ? 1.42 : 1.0;
      targetYawRate *= rawKick;
      this.yawRate += (targetYawRate - this.yawRate) * (1 - Math.exp(-13.5 * clampedDt));
    }

    this.heading += this.yawRate * clampedDt;

    latSpeed *= Math.exp(-lateralGrip * clampedDt);

    const nFwdX = -Math.sin(this.heading);
    const nFwdZ = -Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = -Math.sin(this.heading);

    this.vx = nFwdX * fwdSpeed + nRightX * latSpeed;
    this.vz = nFwdZ * fwdSpeed + nRightZ * latSpeed;

    this.x += this.vx * clampedDt;
    this.z += this.vz * clampedDt;

    this.resolveCollisions();

    // Exact wheel spin angular velocity matching 3:10 wheel radius
    this.wheelSpin -= (fwdSpeed / WHEEL_RADIUS) * clampedDt;

    const absLat = Math.abs(latSpeed);
    const scaleLat = absLat / RC_SCALE_FACTOR;
    this.slipDeg =
      scaleSpeed > 1.2
        ? Math.min(85, Math.abs((Math.atan2(latSpeed, Math.max(0.18, absFwd)) * 180) / Math.PI))
        : 0;
    const rawSlip =
      (scaleLat > 1.35 && scaleSpeed > 3.2 ? Math.min(1, (scaleLat - 1.1) / 6.0) : 0) +
      (input.handbrake && scaleSpeed > 2.5 ? 0.55 : 0);
    this.slipAmount = Math.min(1, rawSlip);

    this.updateScoringAndLaps(clampedDt, fwdSpeed, absLat, speedMs);

    // Subtle crisp suspension pitch & roll
    const longAccel = (fwdSpeed - this.lastForwardSpeed) / Math.max(0.001, clampedDt);
    this.lastForwardSpeed = fwdSpeed;

    const targetPitch = clamp((longAccel / RC_SCALE_FACTOR) * 0.0038, -0.052, 0.044);
    const targetRoll = clamp(-this.yawRate * (fwdSpeed / RC_SCALE_FACTOR) * 0.0024, -0.072, 0.072);

    const kSpring = 52;
    const kDamp = 9.8;
    this.pitchVel += ((targetPitch - this.pitch) * kSpring - this.pitchVel * kDamp) * clampedDt;
    this.pitch += this.pitchVel * clampedDt;

    this.rollVel += ((targetRoll - this.roll) * kSpring - this.rollVel * kDamp) * clampedDt;
    this.roll += this.rollVel * clampedDt;
  }

  public getTelemetry(): DriveTelemetry {
    return {
      speedKmh: Math.round(this.speedKmh),
      rpm: Math.round(this.rpm),
      gear: this.gear,
      transmission: this.transmission,
      redline: this.rpm >= REDLINE_RPM,
      limiterActive: this.limiterActive,
      drifting: this.slipAmount > 0.22,
      slipDeg: Math.round(this.slipDeg),
      arena: this.arenaId,
      rcCamera: this.rcCamera,
      gyroEnabled: this.gyroEnabled,
      driftScore: Math.round(this.driftScore),
      liveDriftPoints: Math.round(this.liveDriftPoints),
      comboMultiplier: this.comboMultiplier,
      inClippingZone: this.inClippingZone,
      lap: this.lap,
      lapTimeMs: Math.round(this.lapTimeMs),
      bestLapMs: this.bestLapMs,
    };
  }
}
