/** What the player can see, as far as the traffic cares: nothing may appear or vanish in plain sight. */
import * as THREE from "three";
import type { Game } from "../types";
import { damp } from "../util";

export class View {
  camX = 0;
  camY = 0;
  camZ = 0;
  /** the point the traffic gathers round: the player, or the ground under the camera when it is off somewhere else */
  x = 0;
  z = 0;
  /** how that point moves, so that traffic is put where the player is going */
  vx = 0;
  vz = 0;
  /** the point moved at one go this frame (a new start, a cut to another place) */
  jumped = true;
  private readonly m = new THREE.Matrix4();
  private first = true;

  constructor(private readonly g: Game) {}

  update(dt: number) {
    const g = this.g;
    const cam = g.camera;
    this.camX = cam.position.x;
    this.camY = cam.position.y;
    this.camZ = cam.position.z;
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const p = g.player.pos;
    const away = Math.hypot(p.x - this.camX, p.z - this.camZ) > 80;
    const nx = away ? this.camX : p.x;
    const nz = away ? this.camZ : p.z;
    const mx = nx - this.x;
    const mz = nz - this.z;
    this.jumped = this.first || mx * mx + mz * mz > 40 * 40;
    this.first = false;
    if (this.jumped || dt <= 1e-4) this.vx = this.vz = 0;
    else {
      this.vx = damp(this.vx, mx / dt, 3, dt);
      this.vz = damp(this.vz, mz / dt, 3, dt);
    }
    this.x = nx;
    this.z = nz;
  }

  /** Metres from the camera, over the ground. */
  far(x: number, z: number) {
    return Math.hypot(x - this.camX, z - this.camZ);
  }

  /** Inside the picture, with a margin: nothing is said about what stands in between. */
  inFrame(x: number, z: number) {
    const e = this.m.elements;
    const y = 1;
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (w <= 0.1) return false;
    const cx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
    const cy = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
    return cx > -1.15 && cx < 1.15 && cy > -1.4 && cy < 1.4;
  }

  /** Something tall stands between the camera and the point. */
  behindWall(x: number, z: number) {
    return this.g.physics.ray(this.camX, this.camZ, x, z, Math.max(7, this.camY + 3)) !== null;
  }

  /** Can the player see this spot? */
  sees(x: number, z: number) {
    return this.inFrame(x, z) && !this.behindWall(x, z);
  }
}
