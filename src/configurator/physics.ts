import type { CarModelSpec, DriveTelemetry, TransmissionMode } from './types';

export interface DriveInputs {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

export const GEAR_RATIOS = [3.62, 2.19, 1.54, 1.21, 1.0, 0.84]; // 1..6
export const REVERSE_RATIO = -3.3;
export const FINAL_DRIVE = 3.9;
export const IDLE_RPM = 900;
export const REDLINE_RPM = 7500;
export const LIMITER_RPM = 8000;
export const WHEEL_RADIUS = 0.308;

/**
 * Arcade-Sim Drift Physics Engine for Test Drive mode.
 * Coordinates match the GLB car: car faces local -Z!
 * Heading = 0 means facing -Z (forward vector = (-sin(h), -cos(h))).
 */
export class DriftPhysics {
  public x = 0;
  public z = 0;
  public heading = 0; // radians, 0 = facing -Z
  public vx = 0;      // world m/s
  public vz = 0;      // world m/s
  public yawRate = 0; // rad/s

  // Visual outputs
  public steerAngle = 0;
  public wheelSpin = 0;
  public pitch = 0;    // body squat/dive (rad)
  public pitchVel = 0;
  public roll = 0;     // body lateral roll (rad)
  public rollVel = 0;

  // Powertrain
  public transmission: TransmissionMode = 'AT';
  public gear = 1; // -1 = R, 0 = N, 1..6
  public rpm = IDLE_RPM;
  public limiterActive = false;
  public slipAmount = 0; // 0..1 tire smoke & screech intensity
  public slipDeg = 0;
  public speedKmh = 0;

  private limiterCutTimer = 0;
  private shiftCooldown = 0;
  private lastForwardSpeed = 0;

  public reset() {
    this.x = 0;
    this.z = 0;
    this.heading = 0;
    this.vx = 0;
    this.vz = 0;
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
      this.shiftCooldown = 0.14;
    }
  }

  public downshift() {
    if (this.gear > -1 && this.shiftCooldown <= 0) {
      this.gear = this.gear === 1 ? 0 : this.gear === 0 ? -1 : this.gear - 1;
      this.shiftCooldown = 0.14;
    }
  }

  /**
   * Torque curve (Nm) peaking strongly around 4,500–6,000 RPM like an SR20DET turbo.
   */
  private getEngineTorque(rpm: number, spec: CarModelSpec): number {
    const basePeak = 310 + (spec.baseStats.power - 65) * 4.5;
    if (rpm < 1500) return basePeak * 0.42;
    if (rpm < 4500) {
      const t = (rpm - 1500) / 3000;
      return basePeak * (0.42 + t * 0.58);
    }
    if (rpm <= 6000) return basePeak * 1.0;
    if (rpm <= 7800) {
      const t = (rpm - 6000) / 1800;
      return basePeak * (1.0 - t * 0.24);
    }
    return basePeak * 0.5;
  }

  public step(dt: number, input: DriveInputs, spec: CarModelSpec) {
    const clampedDt = Math.min(dt, 0.04);
    if (this.shiftCooldown > 0) this.shiftCooldown -= clampedDt;

    // Car local basis vectors in world XZ plane (facing -Z when heading = 0)
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    // Project world velocity onto car forward & lateral axes
    let fwdSpeed = this.vx * fwdX + this.vz * fwdZ;
    let latSpeed = this.vx * rightX + this.vz * rightZ;
    const absFwd = Math.abs(fwdSpeed);
    const speedMs = Math.hypot(this.vx, this.vz);
    this.speedKmh = speedMs * 3.6;

    // Smooth steering input (slightly tighter lock at low speed, calmer at top speed)
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const maxSteer = 0.62 - Math.min(0.24, speedMs * 0.0055);
    const targetSteer = steerInput * maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-10 * clampedDt));

    // AT Reverse / Drive auto switching when holding Brake near standstill
    if (this.transmission === 'AT') {
      if (this.gear >= 1 && input.brake && !input.throttle && fwdSpeed < 0.8) {
        this.gear = -1;
      } else if (this.gear === -1 && input.throttle && !input.brake && fwdSpeed > -0.8) {
        this.gear = 1;
      }
    }

    // Current gear ratio
    const isNeutral = this.gear === 0;
    const isReverse = this.gear === -1;
    const gearRatio = isNeutral ? 0 : isReverse ? REVERSE_RATIO : GEAR_RATIOS[this.gear - 1];

    // Wheel angular speed & target engine RPM
    const wheelOmega = absFwd / WHEEL_RADIUS;
    const wheelRpm = (wheelOmega * 60) / (Math.PI * 2);
    const clutchRpm = wheelRpm * Math.abs(gearRatio) * FINAL_DRIVE;

    const throttlePedal = isReverse ? (input.brake ? 1 : 0) : (input.throttle ? 1 : 0);
    const brakePedal = isReverse ? (input.throttle ? 1 : 0) : (input.brake ? 1 : 0);

    // Slip clutch when launching from low speed, Neutral, or holding Handbrake
    let desiredRpm = IDLE_RPM;
    if (isNeutral || input.handbrake) {
      desiredRpm = throttlePedal > 0 ? LIMITER_RPM + 120 : IDLE_RPM;
    } else {
      const launchRpm = throttlePedal > 0 ? Math.max(2600, clutchRpm) : IDLE_RPM;
      desiredRpm = Math.max(IDLE_RPM, absFwd < 3.5 ? Math.max(clutchRpm, launchRpm * 0.85) : clutchRpm);
    }

    const rpmLerpRate = throttlePedal > 0 ? (isNeutral || input.handbrake ? 8.5 : 10.5) : 5.2;
    this.rpm += (desiredRpm - this.rpm) * (1 - Math.exp(-rpmLerpRate * clampedDt));

    // Rev limiter bounce cut at 8,000 RPM (stututu!)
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
    this.rpm = Math.max(IDLE_RPM * 0.92, Math.min(LIMITER_RPM + 40, this.rpm));

    // Automatic transmission shifting logic (AT)
    if (this.transmission === 'AT' && !isReverse && this.shiftCooldown <= 0) {
      if (this.rpm >= 6800 && this.gear < 6 && throttlePedal > 0) {
        this.gear++;
        this.shiftCooldown = 0.28;
      } else if (this.rpm <= 2500 && this.gear > 1) {
        this.gear--;
        this.shiftCooldown = 0.24;
      }
    }

    // Engine drive force along forward axis
    const mass = 1280;
    let driveForce = 0;
    if (!isNeutral && throttlePedal > 0 && !this.limiterActive) {
      const torque = this.getEngineTorque(this.rpm, spec);
      // Lugging penalty in MT if gear too tall at low speed
      const lugFactor =
        !isReverse && this.gear >= 3 && this.rpm < 2200 ? 0.52 : 1.0;
      const wheelForce = (torque * Math.abs(gearRatio) * FINAL_DRIVE * 0.86) / WHEEL_RADIUS;
      driveForce = (isReverse ? -1 : 1) * wheelForce * throttlePedal * lugFactor;
    }

    // Braking, aero drag, rolling resistance
    const dragForce = 0.42 * fwdSpeed * Math.abs(fwdSpeed);
    const rollingForce = fwdSpeed * 12.5;
    let brakeForce = 0;
    if (brakePedal > 0) {
      const dir = Math.abs(fwdSpeed) > 0.25 ? Math.sign(fwdSpeed) : 0;
      brakeForce = -dir * 13500 * brakePedal;
    }
    const hbDrag = input.handbrake ? -Math.sign(fwdSpeed) * Math.min(Math.abs(fwdSpeed) * 900, 6800) : 0;

    const netFwdAccel = (driveForce - dragForce - rollingForce + brakeForce + hbDrag) / mass;
    fwdSpeed += netFwdAccel * clampedDt;
    if (brakePedal > 0 && Math.abs(fwdSpeed) < 0.18 && throttlePedal === 0) {
      fwdSpeed = 0;
    }

    // Lateral tire grip & Drift Slip-Angle model!
    const lateralGrip = input.handbrake
      ? 1.45 // Rear breaks loose smoothly on handbrake!
      : Math.abs(steerInput) > 0.5 && speedMs > 9.5
        ? 3.15 // Controlled power-oversteer drift!
        : 6.2;

    // Yaw torque from steering (scales smoothly with speed & kicks out more when drifting)
    const speedFactor = Math.min(1, speedMs / 5.5);
    const fwdSign = fwdSpeed >= -0.2 ? 1 : -1;
    const driftKick = input.handbrake ? 1.85 : throttlePedal > 0 && Math.abs(latSpeed) > 2.4 ? 1.38 : 1.0;
    const targetYawRate = steerInput * speedFactor * 2.45 * fwdSign * driftKick;
    this.yawRate += (targetYawRate - this.yawRate) * (1 - Math.exp(-(input.handbrake ? 7.5 : 8.5) * clampedDt));
    this.heading += this.yawRate * clampedDt;

    // Damp lateral velocity according to current tire grip
    latSpeed *= Math.exp(-lateralGrip * clampedDt);

    // Reconstruct world velocity using NEW heading basis
    const nFwdX = -Math.sin(this.heading);
    const nFwdZ = -Math.cos(this.heading);
    const nRightX = Math.cos(this.heading);
    const nRightZ = -Math.sin(this.heading);

    this.vx = nFwdX * fwdSpeed + nRightX * latSpeed;
    this.vz = nFwdZ * fwdSpeed + nRightZ * latSpeed;

    // Integrate position & clamp inside concrete barrier arena (±79m)
    this.x += this.vx * clampedDt;
    this.z += this.vz * clampedDt;

    const bound = 596;
    if (this.x > bound) { this.x = bound; this.vx *= -0.3; }
    if (this.x < -bound) { this.x = -bound; this.vx *= -0.3; }
    if (this.z > bound) { this.z = bound; this.vz *= -0.3; }
    if (this.z < -bound) { this.z = -bound; this.vz *= -0.3; }

    // Wheel spin rotation (-X rolls forward toward -Z!)
    this.wheelSpin -= (fwdSpeed / WHEEL_RADIUS) * clampedDt;

    // Tire slip angle & drift smoke intensity
    const absLat = Math.abs(latSpeed);
    this.slipDeg = speedMs > 1.5 ? Math.min(85, Math.abs((Math.atan2(latSpeed, Math.max(0.5, absFwd)) * 180) / Math.PI)) : 0;
    const rawSlip =
      (absLat > 1.8 && speedMs > 4.5 ? Math.min(1, (absLat - 1.4) / 7.5) : 0) +
      (input.handbrake && speedMs > 3.5 ? 0.65 : 0);
    this.slipAmount = Math.min(1, rawSlip);

    // Spring-damper Weight Transfer: Pitch (squat/dive) & Roll (cornering lean)
    const longAccel = (fwdSpeed - this.lastForwardSpeed) / Math.max(0.001, clampedDt);
    this.lastForwardSpeed = fwdSpeed;

    // Squat lifts nose (+X rotation tilts front -Z up); Dive dips nose (-X rotation)
    const targetPitch = THREE.MathUtils.clamp(longAccel * 0.0042, -0.055, 0.048);
    // Body roll leans outward opposite lateral turn
    const targetRoll = THREE.MathUtils.clamp(-this.yawRate * fwdSpeed * 0.0022, -0.068, 0.068);

    const kSpring = 46;
    const kDamp = 9.2;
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
      drifting: this.slipAmount > 0.25,
      slipDeg: Math.round(this.slipDeg),
    };
  }
}

// Inline minimal clamp helper to avoid pulling full Three.js inside physics module
const THREE = {
  MathUtils: {
    clamp: (v: number, min: number, max: number) => Math.max(min, Math.min(max, v)),
  },
};
