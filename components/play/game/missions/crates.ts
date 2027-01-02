/** The delivery the robot arrived in: a square of shipping crates to jump out of, on a pallet. One draw call. */
import * as THREE from "three";
import { PALETTE } from "../config";
import { canvas2d, typefaces } from "../draw";
import type { Game } from "../types";
import { seeded } from "../util";

/** One face of a crate, drawn pale so that each crate's own colour tints it. The caller owns the texture and disposes of it. */
export async function crateFace(g: Game, stencil = "KIT 01"): Promise<THREE.CanvasTexture> {
  const [canvas, c] = canvas2d(256, 256);
  const fonts = await typefaces(g.canvas);
  c.fillStyle = "#f3efe6";
  c.fillRect(0, 0, 256, 256);
  // planks
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.18)";
    c.fillRect(0, i * 43, 256, 41);
    c.fillStyle = "rgba(0,0,0,0.22)";
    c.fillRect(0, i * 43 + 41, 256, 2);
  }
  // the frame and its brace
  c.strokeStyle = "rgba(20,16,30,0.5)";
  c.lineWidth = 26;
  c.strokeRect(13, 13, 230, 230);
  c.lineWidth = 20;
  c.beginPath();
  c.moveTo(26, 230);
  c.lineTo(230, 26);
  c.stroke();
  c.strokeStyle = "rgba(255,255,255,0.35)";
  c.lineWidth = 3;
  c.strokeRect(27, 27, 202, 202);
  // the stencil
  c.fillStyle = "rgba(10,13,28,0.82)";
  c.font = `800 44px ${fonts.display}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.save();
  c.translate(128, 150);
  c.fillStyle = "#f3efe6";
  c.fillRect(-84, -30, 168, 60);
  c.fillStyle = "rgba(10,13,28,0.86)";
  c.fillText(stencil, 0, 3);
  c.restore();
  // this way up
  c.fillStyle = "rgba(10,13,28,0.8)";
  for (const x of [66, 104]) {
    c.beginPath();
    c.moveTo(x, 48);
    c.lineTo(x + 15, 70);
    c.lineTo(x + 6, 70);
    c.lineTo(x + 6, 96);
    c.lineTo(x - 6, 96);
    c.lineTo(x - 6, 70);
    c.lineTo(x - 15, 70);
    c.closePath();
    c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export interface Pen {
  /** half the side of the free square inside, in metres */
  readonly inner: number;
  dispose(): void;
}

const SIZE = 1.12;
const HIGH = 0.72;

/** Builds the pen around (x, z): crates all round, one high on the three sides to jump out by, stacked up along the back (north). */
export async function buildPen(g: Game, x: number, z: number): Promise<Pen> {
  const rng = seeded(4811);
  const inner = 3;
  const edge = inner + SIZE / 2 + 0.05;
  const perSide = 7;
  const step = (edge * 2) / (perSide - 1);
  const places: { x: number; z: number; y: number; turn: number; scale: number }[] = [];
  const ground: { x: number; z: number }[] = [];
  for (let i = 0; i < perSide; i++) {
    const t = -edge + i * step;
    ground.push({ x: t, z: -edge }, { x: t, z: edge });
    if (i > 0 && i < perSide - 1) ground.push({ x: -edge, z: t }, { x: edge, z: t });
  }
  for (const p of ground) {
    places.push({ x: p.x, z: p.z, y: 0, turn: (rng() - 0.5) * 0.16, scale: 1 });
    // the back (the side towards the water) is two crates high all along, and so are the sides for a little way:
    // that way is not the way out
    const back = p.z < -edge + 0.1;
    const side = Math.abs(p.x) > edge - 0.1 && p.z < -0.5;
    if (back || (side && rng() < 0.6)) places.push({ x: p.x + (rng() - 0.5) * 0.12, z: p.z + (rng() - 0.5) * 0.12, y: HIGH, turn: (rng() - 0.5) * 0.5, scale: 0.9 });
    // and here and there a third
    if (back && rng() < 0.35) places.push({ x: p.x + (rng() - 0.5) * 0.1, z: p.z + (rng() - 0.5) * 0.1, y: HIGH + HIGH * 0.9, turn: (rng() - 0.5) * 0.7, scale: 0.8 });
  }

  const texture = await crateFace(g);
  const geometry = new THREE.BoxGeometry(SIZE, HIGH, SIZE).translate(0, HIGH / 2, 0);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.78, metalness: 0.02 });
  // the crates, and the pallet in the middle as one more instance
  const mesh = new THREE.InstancedMesh(geometry, material, places.length + 1);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const tints = [PALETTE.sun, PALETTE.tomato, "#3f6bff", "#f1e7d0", PALETTE.sun, "#f1e7d0"];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const color = new THREE.Color();
  const solids: number[] = [];
  places.forEach((p, i) => {
    q.setFromAxisAngle(up, p.turn);
    m.compose(at.set(x + p.x, p.y, z + p.z), q, size.setScalar(p.scale));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, color.set(tints[Math.floor(rng() * tints.length)]));
    const half = (SIZE * p.scale) / 2;
    solids.push(g.physics.addBox(x + p.x - half, z + p.z - half, x + p.x + half, z + p.z + half, p.y + HIGH * p.scale, "crate"));
  });
  q.identity();
  m.compose(at.set(x, 0, z), q, size.set(2.2, 0.18, 2.2));
  mesh.setMatrixAt(places.length, m);
  mesh.setColorAt(places.length, color.set("#b9935a"));
  solids.push(g.physics.addBox(x - 1.23, z - 1.23, x + 1.23, z + 1.23, 0.13, "pallet"));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  g.scene.add(mesh);

  return {
    inner,
    dispose() {
      g.scene.remove(mesh);
      for (const id of solids) g.physics.remove(id);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
