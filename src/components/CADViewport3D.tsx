import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Expand,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  Ruler,
  Scissors,
  SlidersHorizontal,
} from 'lucide-react';
import { useWorkspaceStore, type CameraPreset, type ViewportOverlayMode } from '../store/useWorkspaceStore';
import type {
  CADAssemblySpec,
  CADComponentSpec,
  DesignHistoryEvent,
  InterferenceReport,
  SimulationSuite,
} from '../types/engineering';

interface CADViewport3DProps {
  cad: CADAssemblySpec;
  simulations: SimulationSuite;
  interference: InterferenceReport;
  playbackActive?: boolean;
  playbackStepIndex?: number;
  historyEvents?: DesignHistoryEvent[];
  selectedOperationId?: string | null;
}

// Calibrated engineering colormap (Blue -> Cyan -> Green -> Yellow -> Red)
function evalEngineeringColor(tRaw: number, target = new THREE.Color()): THREE.Color {
  const t = Math.max(0, Math.min(1, tRaw));
  if (t < 0.25) {
    const u = t / 0.25;
    return target.setRGB(0.1, 0.25 + 0.65 * u, 0.92);
  }
  if (t < 0.5) {
    const u = (t - 0.25) / 0.25;
    return target.setRGB(0.1 + 0.1 * u, 0.9 - 0.05 * u, 0.92 * (1 - u) + 0.25 * u);
  }
  if (t < 0.75) {
    const u = (t - 0.5) / 0.25;
    return target.setRGB(0.2 + 0.78 * u, 0.85, 0.25 * (1 - u));
  }
  const u = (t - 0.75) / 0.25;
  return target.setRGB(0.98, 0.85 * (1 - u) + 0.12 * u, 0.08);
}

// Procedural involute-like gear tooth shape
function createGearGeometry(
  pitchDiamMm: number,
  tipDiamMm: number,
  rootDiamMm: number,
  boreDiamMm: number,
  teeth: number,
  faceWidthMm: number,
  helixDeg: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const rRoot = Math.max(4, rootDiamMm / 2);
  const rTip = Math.max(rRoot + 2, tipDiamMm / 2);
  const rPitch = Math.max(rRoot + 1, pitchDiamMm / 2);
  const z = Math.max(10, Math.min(84, Math.round(teeth)));
  const step = (Math.PI * 2) / z;

  for (let i = 0; i < z; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.30;
    const a3 = a0 + step * 0.50;
    const a4 = a0 + step * 0.62;
    const a5 = a0 + step * 0.82;

    const p0x = Math.cos(a0) * rRoot, p0y = Math.sin(a0) * rRoot;
    const p1x = Math.cos(a1) * rRoot, p1y = Math.sin(a1) * rRoot;
    const p2x = Math.cos(a2) * rPitch, p2y = Math.sin(a2) * rPitch;
    const p3x = Math.cos(a3) * rTip, p3y = Math.sin(a3) * rTip;
    const p4x = Math.cos(a4) * rTip, p4y = Math.sin(a4) * rTip;
    const p5x = Math.cos(a5) * rPitch, p5y = Math.sin(a5) * rPitch;

    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(p1x, p1y);
    shape.lineTo(p2x, p2y);
    shape.lineTo(p3x, p3y);
    shape.lineTo(p4x, p4y);
    shape.lineTo(p5x, p5y);
  }
  shape.closePath();

  const boreR = Math.max(2, boreDiamMm / 2);
  if (boreR < rRoot - 2) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, boreR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: faceWidthMm,
    bevelEnabled: true,
    bevelThickness: Math.min(1.5, faceWidthMm * 0.04),
    bevelSize: Math.min(1.2, faceWidthMm * 0.03),
    bevelSegments: 2,
    steps: Math.abs(helixDeg) > 1 ? 6 : 1,
  });
  geo.translate(0, 0, -faceWidthMm / 2);

  // Apply helical twist along Z if helical gear
  if (Math.abs(helixDeg) > 0.5) {
    const pos = geo.attributes.position;
    const twistRate = (Math.tan((helixDeg * Math.PI) / 180) / Math.max(rPitch, 10));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const zCoord = pos.getZ(i);
      const angle = zCoord * twistRate;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      pos.setX(i, x * cos - y * sin);
      pos.setY(i, x * sin + y * cos);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return geo;
}

function createSteppedShaftGroup(comp: CADComponentSpec, mat: THREE.Material): THREE.Group {
  const grp = new THREE.Group();
  const L = comp.dimensions_mm.overall_length ?? 220;
  const dMain = comp.dimensions_mm.main_diameter ?? 36;
  const dSeat = comp.dimensions_mm.bearing_seat_diameter ?? 30;
  const dShld = comp.dimensions_mm.shoulder_diameter ?? dMain + 8;

  const rMain = dMain / 2;
  const rSeat = dSeat / 2;
  const rShld = dShld / 2;

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0, -L / 2),
    new THREE.Vector2(rSeat - 1.5, -L / 2),
    new THREE.Vector2(rSeat, -L / 2 + 2),
    new THREE.Vector2(rSeat, -L * 0.25),
    new THREE.Vector2(rMain, -L * 0.24),
    new THREE.Vector2(rMain, -L * 0.14),
    new THREE.Vector2(rShld, -L * 0.13),
    new THREE.Vector2(rShld, L * 0.08),
    new THREE.Vector2(rMain, L * 0.09),
    new THREE.Vector2(rMain, L * 0.25),
    new THREE.Vector2(rSeat, L * 0.26),
    new THREE.Vector2(rSeat, L / 2 - 2),
    new THREE.Vector2(rSeat - 1.5, L / 2),
    new THREE.Vector2(0, L / 2),
  ];

  const lathe = new THREE.LatheGeometry(pts, 40);
  lathe.rotateX(Math.PI / 2); // Align along Z
  const shaftMesh = new THREE.Mesh(lathe, mat);
  shaftMesh.castShadow = true;
  shaftMesh.receiveShadow = true;
  grp.add(shaftMesh);

  // Add machined keyway / keystock visual detail
  const kw = comp.dimensions_mm.keyway_width ?? 10;
  const keyGeo = new THREE.BoxGeometry(kw, 5, L * 0.24);
  const keyMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.8 });
  const keyMesh = new THREE.Mesh(keyGeo, keyMat);
  keyMesh.position.set(0, rSeat + 1.2, L * 0.36);
  grp.add(keyMesh);

  return grp;
}

function createBearingGroup(comp: CADComponentSpec, raceMat: THREE.Material): THREE.Group {
  const grp = new THREE.Group();
  const d = comp.dimensions_mm.bore_diameter ?? 30;
  const D = comp.dimensions_mm.outer_diameter ?? 72;
  const B = comp.dimensions_mm.width ?? 18;
  const rIn = d / 2;
  const rOut = D / 2;
  const rMid = (rIn + rOut) / 2;
  const ringThick = (rOut - rIn) * 0.26;

  // Inner & Outer race rings via ExtrudeGeometry
  const outerShape = new THREE.Shape();
  outerShape.absarc(0, 0, rOut, 0, Math.PI * 2, false);
  const outerHole = new THREE.Path();
  outerHole.absarc(0, 0, rOut - ringThick, 0, Math.PI * 2, true);
  outerShape.holes.push(outerHole);
  const outerGeo = new THREE.ExtrudeGeometry(outerShape, { depth: B, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 1 });
  outerGeo.translate(0, 0, -B / 2);

  const innerShape = new THREE.Shape();
  innerShape.absarc(0, 0, rIn + ringThick, 0, Math.PI * 2, false);
  const innerHole = new THREE.Path();
  innerHole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
  innerShape.holes.push(innerHole);
  const innerGeo = new THREE.ExtrudeGeometry(innerShape, { depth: B, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 1 });
  innerGeo.translate(0, 0, -B / 2);

  const outerMesh = new THREE.Mesh(outerGeo, raceMat);
  const innerMesh = new THREE.Mesh(innerGeo, raceMat);
  outerMesh.castShadow = true;
  innerMesh.castShadow = true;
  grp.add(outerMesh, innerMesh);

  // Rolling balls using InstancedMesh
  const ballCount = 12;
  const ballR = (rOut - rIn) * 0.23;
  const ballGeo = new THREE.SphereGeometry(ballR, 16, 16);
  const ballMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, metalness: 0.98, roughness: 0.08 });
  const balls = new THREE.InstancedMesh(ballGeo, ballMat, ballCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ballCount; i++) {
    const a = (i / ballCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * rMid, Math.sin(a) * rMid, 0);
    dummy.updateMatrix();
    balls.setMatrixAt(i, dummy.matrix);
  }
  balls.instanceMatrix.needsUpdate = true;
  balls.computeBoundingSphere();
  grp.add(balls);

  return grp;
}

function createHousingGroup(comp: CADComponentSpec, mat: THREE.Material): THREE.Group {
  const grp = new THREE.Group();
  const W = comp.dimensions_mm.width ?? 320;
  const H = comp.dimensions_mm.height ?? 240;
  const D = comp.dimensions_mm.depth ?? 210;
  const wall = comp.dimensions_mm.wall_thickness ?? 14;
  const cd = comp.dimensions_mm.center_distance ?? 120;

  // Lower cast sump + side walls (cutaway top/front visibility so internals shine)
  const lowerMat = mat.clone();
  if (lowerMat instanceof THREE.MeshStandardMaterial) {
    lowerMat.transparent = true;
    lowerMat.opacity = 0.34;
    lowerMat.depthWrite = false;
  }

  const baseFootGeo = new THREE.BoxGeometry(W + 44, wall * 1.3, D + 28);
  const baseFoot = new THREE.Mesh(baseFootGeo, mat);
  baseFoot.position.set(0, -H / 2 - wall * 0.5, 0);
  baseFoot.receiveShadow = true;
  baseFoot.castShadow = true;
  grp.add(baseFoot);

  // Housing body shell (semi-transparent cutaway enclosure)
  const bodyGeo = new THREE.BoxGeometry(W, H, D);
  const bodyMesh = new THREE.Mesh(bodyGeo, lowerMat);
  bodyMesh.renderOrder = 4;
  grp.add(bodyMesh);

  // Crisp machined edges on housing
  const edgeGeo = new THREE.EdgesGeometry(bodyGeo, 15);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.55 });
  grp.add(new THREE.LineSegments(edgeGeo, edgeMat));

  // Bearing bore bosses on front & rear faces
  const bossR1 = ((comp.dimensions_mm.bore_in_od ?? 72) / 2) + 12;
  const bossR2 = ((comp.dimensions_mm.bore_out_od ?? 100) / 2) + 12;
  const boss1Geo = new THREE.CylinderGeometry(bossR1, bossR1, D + 12, 28, 1, true);
  boss1Geo.rotateX(Math.PI / 2);
  const boss1 = new THREE.Mesh(boss1Geo, mat);
  boss1.position.set(-cd / 2, 0, 0);
  grp.add(boss1);

  const boss2Geo = new THREE.CylinderGeometry(bossR2, bossR2, D + 12, 28, 1, true);
  boss2Geo.rotateX(Math.PI / 2);
  const boss2 = new THREE.Mesh(boss2Geo, mat);
  boss2.position.set(cd / 2, 0, 0);
  grp.add(boss2);

  // Split flange bolts (InstancedMesh)
  const boltGeo = new THREE.CylinderGeometry(5, 5, 16, 6);
  const boltMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.25 });
  const bolts = new THREE.InstancedMesh(boltGeo, boltMat, 8);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 8; i++) {
    const side = i < 4 ? -1 : 1;
    const idx = i % 4;
    const zPos = -D * 0.36 + (idx * D * 0.72) / 3;
    dummy.position.set(side * (W / 2 + 6), 0, zPos);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  bolts.computeBoundingSphere();
  grp.add(bolts);

  return grp;
}

function buildComponentObject(
  comp: CADComponentSpec,
  material: THREE.Material
): THREE.Group {
  let grp: THREE.Group;

  if (comp.shape_kind === 'helical_gear' || comp.shape_kind === 'spur_gear') {
    grp = new THREE.Group();
    const geo = createGearGeometry(
      comp.dimensions_mm.pitch_diameter ?? 80,
      comp.dimensions_mm.tip_diameter ?? 87,
      comp.dimensions_mm.root_diameter ?? 72,
      comp.dimensions_mm.bore_diameter ?? 35,
      comp.dimensions_mm.teeth ?? 20,
      comp.dimensions_mm.face_width ?? 45,
      comp.dimensions_mm.helix_angle_deg ?? 0
    );
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'stepped_shaft') {
    grp = createSteppedShaftGroup(comp, material);
  } else if (comp.shape_kind === 'rolling_bearing') {
    grp = createBearingGroup(comp, material);
  } else if (comp.shape_kind === 'housing_box') {
    grp = createHousingGroup(comp, material);
  } else if (comp.shape_kind === 'bracket_body') {
    grp = new THREE.Group();
    const L = comp.dimensions_mm.length ?? 320;
    const H = comp.dimensions_mm.height ?? 110;
    const B = comp.dimensions_mm.width ?? 75;
    const tw = comp.dimensions_mm.web_thickness ?? 12;
    const tf = comp.dimensions_mm.flange_thickness ?? 14;
    // I-beam cross section in YZ extruded along X
    const shape = new THREE.Shape();
    shape.moveTo(-B / 2, -H / 2);
    shape.lineTo(B / 2, -H / 2);
    shape.lineTo(B / 2, -H / 2 + tf);
    shape.lineTo(tw / 2, -H / 2 + tf);
    shape.lineTo(tw / 2, H / 2 - tf);
    shape.lineTo(B / 2, H / 2 - tf);
    shape.lineTo(B / 2, H / 2);
    shape.lineTo(-B / 2, H / 2);
    shape.lineTo(-B / 2, H / 2 - tf);
    shape.lineTo(-tw / 2, H / 2 - tf);
    shape.lineTo(-tw / 2, -H / 2 + tf);
    shape.lineTo(-B / 2, -H / 2 + tf);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: true, bevelSize: 1.5, bevelThickness: 1.5, bevelSegments: 2 });
    geo.rotateY(Math.PI / 2);
    geo.translate(-L / 2, 0, 0);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'bracket_flange') {
    grp = new THREE.Group();
    const W = comp.dimensions_mm.width ?? 18;
    const H = comp.dimensions_mm.height ?? 180;
    const D = comp.dimensions_mm.depth ?? 115;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), material);
    plate.castShadow = true;
    plate.receiveShadow = true;
    grp.add(plate);

    const nBolts = Math.max(2, comp.dimensions_mm.bolt_count ?? 4);
    const bDiam = comp.dimensions_mm.bolt_diam ?? 14;
    const boltGeo = new THREE.CylinderGeometry(bDiam * 0.75, bDiam * 0.75, W + 14, 6);
    boltGeo.rotateZ(Math.PI / 2);
    const boltMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.3 });
    const bolts = new THREE.InstancedMesh(boltGeo, boltMat, nBolts);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nBolts; i++) {
      const top = i < nBolts / 2 ? 1 : -1;
      const side = i % 2 === 0 ? 1 : -1;
      dummy.position.set(0, top * (H * 0.36), side * (D * 0.32));
      dummy.updateMatrix();
      bolts.setMatrixAt(i, dummy.matrix);
    }
    bolts.instanceMatrix.needsUpdate = true;
    bolts.computeBoundingSphere();
    grp.add(bolts);
  } else if (comp.shape_kind === 'bracket_rib') {
    grp = new THREE.Group();
    const L = comp.dimensions_mm.length ?? 200;
    const H = comp.dimensions_mm.height ?? 55;
    const t = comp.dimensions_mm.thickness ?? 12;
    const shape = new THREE.Shape();
    shape.moveTo(-L / 2, H / 2);
    shape.lineTo(L / 2, H / 2);
    shape.lineTo(-L / 2, -H / 2);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelSize: 1, bevelThickness: 1 });
    geo.translate(0, 0, -t / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'vessel_shell') {
    grp = new THREE.Group();
    const id = comp.dimensions_mm.internal_diameter ?? 600;
    const od = comp.dimensions_mm.outer_diameter ?? 628;
    const L = comp.dimensions_mm.length ?? 1600;
    const isHX = comp.id.includes('hx');
    const shellMat = material.clone();
    if (isHX && shellMat instanceof THREE.MeshStandardMaterial) {
      shellMat.transparent = true;
      shellMat.opacity = 0.32;
      shellMat.depthWrite = false;
    }
    const geo = new THREE.CylinderGeometry(od / 2, od / 2, L, 48, 1, false);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, shellMat);
    mesh.castShadow = !isHX;
    mesh.receiveShadow = true;
    grp.add(mesh);
    // Saddle supports
    const saddleGeo = new THREE.BoxGeometry(od * 0.72, od * 0.18, 90);
    const saddleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.5 });
    for (const zOff of [-L * 0.3, L * 0.3]) {
      const s = new THREE.Mesh(saddleGeo, saddleMat);
      s.position.set(0, -id / 2 - od * 0.08, zOff);
      grp.add(s);
    }
  } else if (comp.shape_kind === 'vessel_head') {
    grp = new THREE.Group();
    const D = comp.dimensions_mm.diameter ?? 780;
    const depth = comp.dimensions_mm.depth ?? D / 4;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.cos(t) * (D / 2), Math.sin(t) * depth));
    }
    const geo = new THREE.LatheGeometry(pts, 44);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'vessel_nozzle') {
    grp = new THREE.Group();
    const bore = comp.dimensions_mm.diameter ?? 100;
    const fOd = comp.dimensions_mm.flange_od ?? 180;
    const H = comp.dimensions_mm.height ?? 130;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(bore / 2 + 8, bore / 2 + 8, H, 28), material);
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(fOd / 2, fOd / 2, 22, 32), material);
    flange.position.set(0, H / 2 - 11, 0);
    grp.add(neck, flange);
  } else if (comp.shape_kind === 'hx_tube_bundle') {
    grp = new THREE.Group();
    const nTubes = Math.min(64, comp.dimensions_mm.tube_count ?? 48);
    const tOd = comp.dimensions_mm.tube_od ?? 19.05;
    const L = comp.dimensions_mm.length ?? 2000;
    const bundleD = comp.dimensions_mm.bundle_diameter ?? 280;
    const tubeGeo = new THREE.CylinderGeometry(tOd / 2, tOd / 2, L, 10);
    tubeGeo.rotateX(Math.PI / 2);
    const tubes = new THREE.InstancedMesh(tubeGeo, material, nTubes);
    const dummy = new THREE.Object3D();
    const pitch = tOd * 1.45;
    let placed = 0;
    for (let ring = 0; ring < 8 && placed < nTubes; ring++) {
      if (ring === 0) {
        dummy.position.set(0, 0, 0);
        dummy.updateMatrix();
        tubes.setMatrixAt(placed++, dummy.matrix);
      } else {
        const rad = Math.min(bundleD / 2 - tOd, ring * pitch);
        const count = Math.min(nTubes - placed, ring * 6);
        for (let j = 0; j < count; j++) {
          const a = (j / count) * Math.PI * 2;
          dummy.position.set(Math.cos(a) * rad, Math.sin(a) * rad, 0);
          dummy.updateMatrix();
          tubes.setMatrixAt(placed++, dummy.matrix);
        }
      }
    }
    tubes.count = placed;
    tubes.instanceMatrix.needsUpdate = true;
    tubes.computeBoundingSphere();
    grp.add(tubes);
  } else if (comp.shape_kind === 'imported_mesh' && comp.custom_triangles && comp.custom_triangles.length > 0) {
    grp = new THREE.Group();
    const tris = comp.custom_triangles;
    const positions = new Float32Array(tris.length * 9);
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let v = 0; v < 3; v++) {
        positions[i * 9 + v * 3] = t[v][0] ?? 0;
        positions[i * 9 + v * 3 + 1] = t[v][1] ?? 0;
        positions[i * 9 + v * 3 + 2] = t[v][2] ?? 0;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    geo.center();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
  } else if (
    comp.shape_kind === 'floor_slab' ||
    comp.shape_kind === 'structural_wall' ||
    comp.shape_kind === 'structural_column' ||
    comp.shape_kind === 'roof_truss' ||
    comp.shape_kind === 'pcb_board' ||
    comp.shape_kind === 'enclosure_chassis' ||
    comp.shape_kind === 'solar_panel' ||
    comp.shape_kind === 'parametric_box'
  ) {
    grp = new THREE.Group();
    const dx = Math.max(2, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const dy = Math.max(2, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const dz = Math.max(2, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    const boxGeo = new THREE.BoxGeometry(dx, dy, dz);
    const bodyMat =
      comp.shape_kind === 'structural_wall' || comp.shape_kind === 'enclosure_chassis'
        ? (() => {
            const m = material.clone();
            if (m instanceof THREE.MeshStandardMaterial) {
              m.transparent = true;
              m.opacity = comp.shape_kind === 'structural_wall' ? 0.42 : 0.45;
              m.depthWrite = false;
            }
            return m;
          })()
        : material;
    const mesh = new THREE.Mesh(boxGeo, bodyMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
    const edgeGeo = new THREE.EdgesGeometry(boxGeo, 20);
    grp.add(new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.45 })));
  } else if (comp.shape_kind === 'i_beam' || comp.shape_kind === 'truss_member' || comp.shape_kind === 'robot_link') {
    grp = new THREE.Group();
    const dx = Math.max(6, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const dy = Math.max(6, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const dz = Math.max(6, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    if (comp.shape_kind === 'i_beam') {
      const tf = Math.max(4, dy * 0.14);
      const tw = Math.max(4, dz * 0.14);
      const shape = new THREE.Shape();
      shape.moveTo(-dz / 2, -dy / 2);
      shape.lineTo(dz / 2, -dy / 2);
      shape.lineTo(dz / 2, -dy / 2 + tf);
      shape.lineTo(tw / 2, -dy / 2 + tf);
      shape.lineTo(tw / 2, dy / 2 - tf);
      shape.lineTo(dz / 2, dy / 2 - tf);
      shape.lineTo(dz / 2, dy / 2);
      shape.lineTo(-dz / 2, dy / 2);
      shape.lineTo(-dz / 2, dy / 2 - tf);
      shape.lineTo(-tw / 2, dy / 2 - tf);
      shape.lineTo(-tw / 2, -dy / 2 + tf);
      shape.lineTo(-dz / 2, -dy / 2 + tf);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: dx, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.translate(-dx / 2, 0, 0);
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      grp.add(mesh);
    } else {
      const geo = new THREE.BoxGeometry(dx, dy, dz);
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      grp.add(mesh);
    }
  } else if (comp.shape_kind === 'pipe_segment' || comp.shape_kind === 'parametric_cylinder' || comp.shape_kind === 'tank_silo') {
    grp = new THREE.Group();
    const dx = Math.max(6, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const dy = Math.max(6, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const dz = Math.max(6, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    const len = Math.max(dx, dy, dz);
    const rad = Math.min(dx, dy, dz) / 2;
    const geo = new THREE.CylinderGeometry(rad, rad, len, 32);
    if (dx >= dy && dx >= dz) geo.rotateZ(Math.PI / 2);
    else if (dz >= dy && dz >= dx) geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'parametric_cone') {
    grp = new THREE.Group();
    const dx = Math.max(6, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const dy = Math.max(6, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const geo = new THREE.ConeGeometry(dx / 2, dy, 32);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    grp.add(mesh);
  } else if (comp.shape_kind === 'airfoil_wing') {
    grp = new THREE.Group();
    const span = Math.max(50, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const thick = Math.max(8, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const chord = Math.max(30, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    const shape = new THREE.Shape();
    shape.moveTo(-chord / 2, 0);
    shape.quadraticCurveTo(-chord * 0.2, thick * 0.8, chord / 2, 0);
    shape.quadraticCurveTo(-chord * 0.2, -thick * 0.45, -chord / 2, 0);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false });
    geo.rotateY(Math.PI / 2);
    geo.translate(-span / 2, 0, 0);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    grp.add(mesh);
  } else {
    grp = new THREE.Group();
    const D = comp.dimensions_mm.diameter ?? Math.max(20, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const t = comp.dimensions_mm.thickness ?? Math.max(10, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    const geo = new THREE.CylinderGeometry(D / 2, D / 2, t, 40);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    grp.add(mesh);
  }

  grp.position.set(comp.position_mm[0], comp.position_mm[1], comp.position_mm[2]);
  grp.rotation.set(
    THREE.MathUtils.degToRad(comp.rotation_deg[0]),
    THREE.MathUtils.degToRad(comp.rotation_deg[1]),
    THREE.MathUtils.degToRad(comp.rotation_deg[2])
  );
  grp.userData.componentId = comp.id;
  grp.traverse((child) => {
    child.userData.componentId = comp.id;
  });
  return grp;
}

export function CADViewport3D({
  cad,
  simulations,
  interference,
  playbackActive = false,
  playbackStepIndex = 0,
  historyEvents = [],
  selectedOperationId = null,
}: CADViewport3DProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const selectedComponentId = useWorkspaceStore((s) => s.selectedComponentId);
  const isolatedComponentId = useWorkspaceStore((s) => s.isolatedComponentId);
  const hiddenComponentIds = useWorkspaceStore((s) => s.hiddenComponentIds);
  const explodeFactor = useWorkspaceStore((s) => s.explodeFactor);
  const sectionEnabled = useWorkspaceStore((s) => s.sectionEnabled);
  const sectionOffset = useWorkspaceStore((s) => s.sectionOffset);
  const overlayMode = useWorkspaceStore((s) => s.overlayMode);
  const measureMode = useWorkspaceStore((s) => s.measureMode);
  const measuredDistanceMm = useWorkspaceStore((s) => s.measuredDistanceMm);
  const cameraPreset = useWorkspaceStore((s) => s.cameraPreset);
  const cameraPresetTrigger = useWorkspaceStore((s) => s.cameraPresetTrigger);

  const setSelectedComponentId = useWorkspaceStore((s) => s.setSelectedComponentId);
  const setExplodeFactor = useWorkspaceStore((s) => s.setExplodeFactor);
  const setSectionEnabled = useWorkspaceStore((s) => s.setSectionEnabled);
  const setSectionOffset = useWorkspaceStore((s) => s.setSectionOffset);
  const setOverlayMode = useWorkspaceStore((s) => s.setOverlayMode);
  const setMeasureMode = useWorkspaceStore((s) => s.setMeasureMode);
  const setMeasuredDistanceMm = useWorkspaceStore((s) => s.setMeasuredDistanceMm);
  const triggerCameraPreset = useWorkspaceStore((s) => s.triggerCameraPreset);
  const resetVisibility = useWorkspaceStore((s) => s.resetVisibility);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  // Refs synced into Three.js loop without tearing down WebGL context
  const stateRef = useRef({
    selectedComponentId,
    isolatedComponentId,
    hiddenComponentIds,
    explodeFactor,
    sectionEnabled,
    sectionOffset,
    overlayMode,
    measureMode,
    playbackActive,
    playbackStepIndex,
    historyEvents,
    selectedOperationId,
  });
  stateRef.current = {
    selectedComponentId,
    isolatedComponentId,
    hiddenComponentIds,
    explodeFactor,
    sectionEnabled,
    sectionOffset,
    overlayMode,
    measureMode,
    playbackActive,
    playbackStepIndex,
    historyEvents,
    selectedOperationId,
  };

  const sceneRefs = useRef<{
    requestRender?: () => void;
    applyVisualState?: () => void;
    setCameraView?: (preset: CameraPreset) => void;
    clearMeasurements?: () => void;
  }>({});

  // Build & manage Three.js lifecycle once per CAD assembly revision
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = Math.max(container.clientWidth, 400);
    const height = Math.max(container.clientHeight, 360);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    scene.fog = new THREE.FogExp2(0x0b1120, 0.00028);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const maxEnv = Math.max(...cad.envelope_mm, 180);
    const camera = new THREE.PerspectiveCamera(42, width / height, 1, maxEnv * 35);
    camera.position.set(maxEnv * 1.15, maxEnv * 0.85, maxEnv * 1.25);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = maxEnv * 0.35;
    controls.maxDistance = maxEnv * 8;

    // 3-point warm/cool engineering studio lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(maxEnv * 1.4, maxEnv * 1.8, maxEnv * 1.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-maxEnv * 1.2, maxEnv * 0.8, -maxEnv * 1.5);
    scene.add(rimLight);

    // Ground CAD Reference Grid + Origin Triad
    const floorY = -cad.envelope_mm[1] / 2 - 28;
    const grid = new THREE.GridHelper(maxEnv * 3.5, 24, 0x334155, 0x1e293b);
    grid.position.y = floorY;
    if (!Array.isArray(grid.material)) {
      grid.material.polygonOffset = true;
      grid.material.polygonOffsetFactor = -1;
      grid.material.polygonOffsetUnits = -1;
    }
    scene.add(grid);

    const axes = new THREE.AxesHelper(maxEnv * 0.25);
    axes.position.set(-cad.envelope_mm[0] * 0.65, floorY + 2, cad.envelope_mm[2] * 0.65);
    scene.add(axes);

    // Clipping plane for live Section View
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), maxEnv);
    const clipVisual = new THREE.Mesh(
      new THREE.PlaneGeometry(maxEnv * 1.6, maxEnv * 1.4),
      new THREE.MeshBasicMaterial({
        color: 0x0284c7,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    clipVisual.visible = false;
    scene.add(clipVisual);

    // Translucent Reference Datum / Sketch Plane (visible during sketch/datum playback steps)
    const refPlaneGroup = new THREE.Group();
    const refPlaneMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const refPlaneMesh = new THREE.Mesh(new THREE.PlaneGeometry(maxEnv * 1.2, maxEnv * 1.2), refPlaneMat);
    refPlaneMesh.rotation.x = -Math.PI / 2;
    const refPlaneEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(maxEnv * 1.2, maxEnv * 1.2)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
    );
    refPlaneEdges.rotation.x = -Math.PI / 2;
    refPlaneGroup.add(refPlaneMesh);
    refPlaneGroup.add(refPlaneEdges);
    refPlaneGroup.visible = false;
    scene.add(refPlaneGroup);

    // Assembly Root
    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);

    const componentObjects = new Map<string, {
      group: THREE.Group;
      basePos: THREE.Vector3;
      explodeVec: THREE.Vector3;
      baseMaterial: THREE.MeshPhysicalMaterial;
      spec: CADComponentSpec;
      revealScale: number;
      targetRevealScale: number;
    }>();

    for (const comp of cad.components) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(comp.color_hex),
        roughness: comp.roughness,
        metalness: comp.metalness,
        clearcoat: comp.metalness > 0.7 ? 0.18 : 0.05,
        clippingPlanes: [clipPlane],
        clipShadows: true,
      });
      const obj = buildComponentObject(comp, mat);
      assemblyGroup.add(obj);
      componentObjects.set(comp.id, {
        group: obj,
        basePos: new THREE.Vector3(...comp.position_mm),
        explodeVec: new THREE.Vector3(...comp.explode_vector_mm),
        baseMaterial: mat,
        spec: comp,
        revealScale: 1,
        targetRevealScale: 1,
      });
    }

    // CFD Streamline particles group (visible only in cfd_velocity mode)
    const cfdGroup = new THREE.Group();
    cfdGroup.visible = false;
    const pCount = 240;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    const pCol = new Float32Array(pCount * 3);
    const cTemp = new THREE.Color();
    const spanZ = cad.envelope_mm[2] * 0.9;
    const radSpread = Math.min(cad.envelope_mm[0], cad.envelope_mm[1]) * 0.28;
    for (let i = 0; i < pCount; i++) {
      const u = (i % 40) / 40;
      const angle = (i * 2.399) % (Math.PI * 2);
      const r = radSpread * (0.2 + 0.8 * ((i * 17) % 10) / 10);
      pPos[i * 3] = Math.cos(angle) * r;
      pPos[i * 3 + 1] = Math.sin(angle) * r;
      pPos[i * 3 + 2] = -spanZ / 2 + u * spanZ;
      evalEngineeringColor(1 - u * 0.75, cTemp);
      pCol[i * 3] = cTemp.r;
      pCol[i * 3 + 1] = cTemp.g;
      pCol[i * 3 + 2] = cTemp.b;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
    const pMat = new THREE.PointsMaterial({ size: Math.max(4, maxEnv * 0.018), vertexColors: true, transparent: true, opacity: 0.9 });
    const cfdPoints = new THREE.Points(pGeo, pMat);
    cfdGroup.add(cfdPoints);
    scene.add(cfdGroup);

    // Measurement Markers & Line
    const measureGroup = new THREE.Group();
    scene.add(measureGroup);
    const measurePts: THREE.Vector3[] = [];
    const pinGeo = new THREE.SphereGeometry(Math.max(3, maxEnv * 0.015), 14, 14);
    const pinMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const rebuildMeasureVisuals = () => {
      while (measureGroup.children.length > 0) {
        const ch = measureGroup.children[0];
        measureGroup.remove(ch);
      }
      for (const pt of measurePts) {
        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.position.copy(pt);
        measureGroup.add(pin);
      }
      if (measurePts.length === 2) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints(measurePts);
        const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
        measureGroup.add(line);
      }
    };

    // Camera transition targets
    const camTargetPos = new THREE.Vector3().copy(camera.position);
    const camTargetLook = new THREE.Vector3(0, 0, 0);
    let camAnimating = false;
    let currentExplode = stateRef.current.explodeFactor;

    const applyVisualState = () => {
      const s = stateRef.current;
      const peakStress = Math.max(simulations.structural_fea.max_von_mises_mpa, 1);
      const peakDisp = Math.max(simulations.structural_fea.max_displacement_mm, 0.001);
      const maxT = simulations.thermal_analysis.max_temp_c;
      const minT = simulations.thermal_analysis.min_temp_c;

      cfdGroup.visible = s.overlayMode === 'cfd_velocity';
      clipVisual.visible = s.sectionEnabled;
      const clipZ = s.sectionOffset * (cad.envelope_mm[2] * 0.55);
      clipPlane.constant = s.sectionEnabled ? clipZ : maxEnv * 10;
      clipVisual.position.z = clipZ;

      const collidedNames = new Set(
        interference.pairs
          .filter((p) => p.status !== 'pass')
          .flatMap((p) => [p.component_a, p.component_b])
      );

      // Compute playback visibility & active visual treatment
      const visibleByHistory = new Set<string>();
      let activeOpEvent: DesignHistoryEvent | null = null;
      if (s.playbackActive && s.historyEvents.length > 0) {
        for (const ev of s.historyEvents) {
          if (ev.sequence_index <= s.playbackStepIndex) {
            if (ev.category === 'feature' || ev.category === 'component' || ev.category === 'body') {
              visibleByHistory.add(ev.component_id);
            }
          }
          if (ev.sequence_index === s.playbackStepIndex) {
            activeOpEvent = ev;
          }
        }
        if (!activeOpEvent && s.selectedOperationId) {
          activeOpEvent = s.historyEvents.find((e) => e.operation_id === s.selectedOperationId) ?? null;
        }
      } else if (s.selectedOperationId && s.historyEvents.length > 0) {
        activeOpEvent = s.historyEvents.find((e) => e.operation_id === s.selectedOperationId) ?? null;
      }

      refPlaneGroup.visible = Boolean(
        s.playbackActive &&
          (s.playbackStepIndex === 0 || activeOpEvent?.visual_treatment === 'reference')
      );

      for (const [id, entry] of componentObjects.entries()) {
        const hiddenByPlayback = s.playbackActive
          ? s.playbackStepIndex === 0 || !visibleByHistory.has(id)
          : false;
        const isHidden =
          hiddenByPlayback ||
          s.hiddenComponentIds.includes(id) ||
          (s.isolatedComponentId !== null && s.isolatedComponentId !== id);

        if (isHidden) {
          entry.group.visible = false;
          entry.revealScale = 0.08;
          entry.targetRevealScale = 0.08;
          continue;
        }

        const wasHidden = !entry.group.visible;
        entry.group.visible = true;
        entry.targetRevealScale = 1;
        if (wasHidden && s.playbackActive) {
          entry.revealScale = 0.12;
        }

        const isSelected = s.selectedComponentId === id;
        const isActiveOpTarget =
          activeOpEvent !== null &&
          (activeOpEvent.component_id === id || activeOpEvent.component_id === 'assembly-root');
        const activeTreatment = isActiveOpTarget ? activeOpEvent!.visual_treatment : null;
        const cMap = simulations.structural_fea.component_stress_map[id];

        entry.group.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          const m = child.material;
          if (!(m instanceof THREE.MeshStandardMaterial)) return;

          m.wireframe = false;
          m.transparent = false;
          m.opacity = 1;

          if (activeTreatment === 'removed' && s.overlayMode === 'pbr') {
            m.color.setHex(0xef4444);
            m.emissive.setHex(0xb91c1c);
            m.emissiveIntensity = 0.55;
            m.wireframe = true;
            m.transparent = true;
            m.opacity = 0.45;
          } else if (activeTreatment === 'failed' && s.overlayMode === 'pbr') {
            m.color.setHex(0xef4444);
            m.emissive.setHex(0x991b1b);
            m.emissiveIntensity = 0.6;
          } else if (activeTreatment === 'created' && s.overlayMode === 'pbr') {
            m.color.set(entry.spec.color_hex);
            m.emissive.setHex(0x10b981);
            m.emissiveIntensity = 0.42;
          } else if (activeTreatment === 'modified' && s.overlayMode === 'pbr') {
            m.color.set(entry.spec.color_hex);
            m.emissive.setHex(0xf59e0b);
            m.emissiveIntensity = 0.4;
          } else if (s.overlayMode === 'pbr') {
            m.color.set(entry.spec.color_hex);
            m.emissive.setHex(isSelected ? 0x0284c7 : 0x000000);
            m.emissiveIntensity = isSelected ? 0.35 : 0;
          } else if (s.overlayMode === 'von_mises') {
            const ratio = cMap ? cMap.peak_mpa / peakStress : 0.15;
            evalEngineeringColor(ratio, m.color);
            m.emissive.setHex(isSelected ? 0x38bdf8 : 0x000000);
            m.emissiveIntensity = isSelected ? 0.25 : 0;
          } else if (s.overlayMode === 'displacement') {
            const ratio = cMap ? cMap.max_disp_mm / peakDisp : 0.1;
            evalEngineeringColor(ratio, m.color);
            m.emissive.setHex(0x000000);
          } else if (s.overlayMode === 'temperature') {
            const isCore = entry.spec.shape_kind.includes('gear') || entry.spec.shape_kind === 'hx_tube_bundle' || entry.spec.shape_kind === 'vessel_nozzle';
            const tRatio = isCore ? 0.92 : entry.spec.shape_kind === 'housing_box' ? 0.38 : 0.68;
            const normT = Math.min(1, Math.max(0, ((minT + (maxT - minT) * tRatio) - minT) / Math.max(maxT - minT, 1)));
            evalEngineeringColor(normT, m.color);
            m.emissive.setHex(0x000000);
          } else if (s.overlayMode === 'collision') {
            if (collidedNames.has(entry.spec.name)) {
              m.color.setHex(0xef4444);
              m.emissive.setHex(0x991b1b);
              m.emissiveIntensity = 0.45;
            } else {
              m.color.setHex(0x334155);
              m.emissive.setHex(0x000000);
            }
          } else {
            m.color.set(entry.spec.color_hex);
            m.emissive.setHex(0x000000);
          }
        });
      }
    };

    // On-demand render loop with Software-WebGL afterDraw pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        let needsAnother = false;

        // Smooth explode interpolation
        const targetExplode = stateRef.current.explodeFactor;
        if (Math.abs(currentExplode - targetExplode) > 0.002) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 10, dt);
          needsAnother = true;
        } else {
          currentExplode = targetExplode;
        }
        for (const entry of componentObjects.values()) {
          entry.group.position.copy(entry.basePos).addScaledVector(entry.explodeVec, currentExplode);
          if (entry.group.visible && Math.abs(entry.revealScale - entry.targetRevealScale) > 0.005) {
            entry.revealScale = THREE.MathUtils.damp(entry.revealScale, entry.targetRevealScale, 12, dt);
            needsAnother = true;
          } else {
            entry.revealScale = entry.targetRevealScale;
          }
          entry.group.scale.setScalar(entry.revealScale);
        }

        // Smooth camera preset transition
        if (camAnimating) {
          camera.position.lerp(camTargetPos, 1 - Math.exp(-8 * dt));
          controls.target.lerp(camTargetLook, 1 - Math.exp(-8 * dt));
          if (camera.position.distanceTo(camTargetPos) < 0.8) {
            camera.position.copy(camTargetPos);
            controls.target.copy(camTargetLook);
            camAnimating = false;
          } else {
            needsAnother = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnother) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const setCameraView = (preset: CameraPreset) => {
      const dist = maxEnv * 1.65;
      camTargetLook.set(0, 0, 0);
      if (preset === 'iso') camTargetPos.set(dist * 0.72, dist * 0.55, dist * 0.82);
      else if (preset === 'front') camTargetPos.set(0, 0, dist);
      else if (preset === 'top') camTargetPos.set(0, dist, 0.01);
      else camTargetPos.set(dist, 0, 0);
      camAnimating = true;
      requestRender();
    };

    controls.addEventListener('start', () => {
      camAnimating = false;
    });
    controls.addEventListener('change', requestRender);

    // Raycasting for component picking & 3D point measurement
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(assemblyGroup.children, true).filter((h) => h.object.visible);
      if (hits.length === 0) {
        if (!stateRef.current.measureMode) {
          setSelectedComponentId(null);
        }
        return;
      }

      if (stateRef.current.measureMode) {
        if (measurePts.length >= 2) measurePts.length = 0;
        measurePts.push(hits[0].point.clone());
        rebuildMeasureVisuals();
        if (measurePts.length === 2) {
          setMeasuredDistanceMm(Math.round(measurePts[0].distanceTo(measurePts[1]) * 100) / 100);
        } else {
          setMeasuredDistanceMm(null);
        }
        requestRender();
      } else {
        const compId = hits[0].object.userData.componentId as string | undefined;
        if (compId) setSelectedComponentId(compId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let resizeRaf = 0;
    let lastW = width;
    let lastH = height;
    const onResize = () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!container) return;
        const w = Math.max(container.clientWidth, 320);
        const h = Math.max(container.clientHeight, 320);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      });
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

    const onContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    sceneRefs.current = {
      requestRender,
      applyVisualState,
      setCameraView,
      clearMeasurements: () => {
        measurePts.length = 0;
        rebuildMeasureVisuals();
        setMeasuredDistanceMm(null);
        requestRender();
      },
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    applyVisualState();
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(resizeRaf);
      clearTimeout(frameId);
      resizeObs.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [cad.project_id, cad.revision, cad.components.length]);

  // Sync reactive viewport state changes without rebuilding Three.js scene
  useEffect(() => {
    sceneRefs.current.applyVisualState?.();
    sceneRefs.current.requestRender?.();
  }, [
    selectedComponentId,
    isolatedComponentId,
    hiddenComponentIds,
    explodeFactor,
    sectionEnabled,
    sectionOffset,
    overlayMode,
    playbackActive,
    playbackStepIndex,
    historyEvents,
    selectedOperationId,
  ]);

  useEffect(() => {
    if (cameraPresetTrigger > 0) {
      sceneRefs.current.setCameraView?.(cameraPreset);
    }
  }, [cameraPresetTrigger, cameraPreset]);

  const overlayButtons: Array<{ id: ViewportOverlayMode; label: string }> = [
    { id: 'pbr', label: 'CAD PBR' },
    { id: 'von_mises', label: 'FEA Stress' },
    { id: 'displacement', label: 'Displacement' },
    { id: 'temperature', label: 'Thermal °C' },
    { id: 'cfd_velocity', label: 'CFD Flow' },
    { id: 'collision', label: 'Interference' },
  ];

  const legendInfo =
    overlayMode === 'von_mises'
      ? { title: 'Von Mises Stress (MPa)', min: '0.0', mid: `${(simulations.structural_fea.max_von_mises_mpa / 2).toFixed(1)}`, max: `${simulations.structural_fea.max_von_mises_mpa}` }
      : overlayMode === 'displacement'
        ? { title: 'Elastic Displacement (mm)', min: '0.000', mid: `${(simulations.structural_fea.max_displacement_mm / 2).toFixed(3)}`, max: `${simulations.structural_fea.max_displacement_mm}` }
        : overlayMode === 'temperature'
          ? { title: 'Temperature (°C)', min: `${simulations.thermal_analysis.min_temp_c}`, mid: `${simulations.thermal_analysis.bulk_fluid_temp_c}`, max: `${simulations.thermal_analysis.max_temp_c}` }
          : overlayMode === 'cfd_velocity'
            ? { title: 'CFD Velocity (m/s)', min: '0.2', mid: `${simulations.cfd_flow.mean_velocity_m_s}`, max: `${simulations.cfd_flow.max_velocity_m_s}` }
            : null;

  const activeStepEvent = playbackActive
    ? historyEvents.find((e) => e.sequence_index === playbackStepIndex) ?? null
    : null;

  return (
    <div ref={wrapperRef} className="relative w-full h-full min-h-[540px] bg-[#0B1120] overflow-hidden rounded-lg border border-slate-800">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {/* Top-left compact spec header (no pill boxes, clean monospace text) */}
      <div className="pointer-events-none absolute top-3 left-4 flex flex-col gap-0.5 text-slate-200">
        <div className="text-xs font-mono text-sky-400">
          CAD REV {cad.revision} · {cad.components.length} PARTS · {cad.total_mass_kg} KG
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          ENVELOPE {cad.envelope_mm[0]} × {cad.envelope_mm[1]} × {cad.envelope_mm[2]} MM
          {cad.generator_plugin ? ` · ${cad.generator_plugin}` : ''}
        </div>
        {playbackActive && (
          <div className="text-[11px] font-mono text-emerald-300 mt-0.5 tabular-nums">
            PLAYBACK STEP {playbackStepIndex}/{historyEvents.length}
            {activeStepEvent ? ` · ${activeStepEvent.operation_label}` : ' · Empty Reference Workspace'}
          </div>
        )}
        {cad.is_conceptual_primitive && (
          <div className="text-[11px] font-mono text-amber-300 mt-0.5">
            CONCEPTUAL PARAMETRIC PRIMITIVES — PRELIMINARY LAYOUT ONLY
          </div>
        )}
      </div>

      {/* Top-right active field legend bar when simulation overlay is active */}
      {legendInfo && (
        <div className="pointer-events-none absolute top-3 right-4 bg-slate-900/90 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 w-52">
          <div className="font-mono text-[11px] text-slate-300 mb-1.5">{legendInfo.title}</div>
          <div
            className="h-2.5 w-full rounded-sm mb-1"
            style={{
              background: 'linear-gradient(90deg, #1940eb 0%, #19d9eb 25%, #33d940 50%, #f5d914 75%, #fa1f14 100%)',
            }}
          />
          <div className="flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
            <span>{legendInfo.min}</span>
            <span>{legendInfo.mid}</span>
            <span>{legendInfo.max}</span>
          </div>
        </div>
      )}

      {/* Measurement Readout Toast */}
      {measureMode && (
        <div className="absolute top-14 left-4 bg-slate-900/95 border border-sky-500/50 rounded-md px-3 py-2 text-xs text-slate-100 flex items-center gap-3">
          <Ruler className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-mono">
            {measuredDistanceMm !== null
              ? `Measured Distance: ${measuredDistanceMm} mm`
              : 'Click 2 points on 3D geometry to measure'}
          </span>
          {measuredDistanceMm !== null && (
            <button
              onClick={() => sceneRefs.current.clearMeasurements?.()}
              className="text-sky-400 hover:text-sky-300 underline text-[11px]"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 bottom-3 w-[min(920px,96%)] transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            onClick={() => setDockCollapsed((c) => !c)}
            className="flex items-center gap-1.5 px-3 py-1 bg-slate-900 border border-b-0 border-slate-700 rounded-t-md text-[11px] font-medium text-slate-300 hover:text-white"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Show CAD Controls' : 'Hide Controls'}</span>
          </button>
        </div>

        <div className="bg-slate-900/95 border border-slate-700 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-200">
          {/* Visualization / Simulation Field Mode */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-md border border-slate-800">
            <Layers className="w-3.5 h-3.5 text-slate-400 mx-1.5 shrink-0" />
            {overlayButtons.map((btn) => (
              <button
                key={btn.id}
                onClick={() => setOverlayMode(btn.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  overlayMode === btn.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Exploded View + Section Cut */}
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodeFactor}
                onChange={(e) => setExplodeFactor(Number(e.target.value))}
                className="w-20 accent-sky-500 cursor-pointer"
              />
              <span className="font-mono w-8 text-right tabular-nums">{Math.round(explodeFactor * 100)}%</span>
            </label>

            <button
              onClick={() => setSectionEnabled(!sectionEnabled)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 ${
                sectionEnabled
                  ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Section</span>
            </button>

            {sectionEnabled && (
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={sectionOffset}
                onChange={(e) => setSectionOffset(Number(e.target.value))}
                className="w-16 accent-sky-500 cursor-pointer"
                title="Section plane Z offset"
              />
            )}

            <button
              onClick={() => {
                setMeasureMode(!measureMode);
                if (measureMode) sceneRefs.current.clearMeasurements?.();
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 ${
                measureMode
                  ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" />
              <span>Measure</span>
            </button>

            {(isolatedComponentId || hiddenComponentIds.length > 0) && (
              <button
                onClick={resetVisibility}
                className="flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[11px] whitespace-nowrap shrink-0"
              >
                <Eye className="w-3 h-3" />
                <span>Show All</span>
              </button>
            )}
          </div>

          {/* Camera Presets & Fullscreen */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-md border border-slate-800">
            <Maximize2 className="w-3.5 h-3.5 text-slate-400 mx-1 shrink-0" />
            {(['iso', 'front', 'top', 'side'] as CameraPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => triggerCameraPreset(p)}
                className="px-2 py-0.5 rounded text-[11px] font-mono uppercase text-slate-400 hover:text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {p}
              </button>
            ))}
            <button
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen 3D Viewport'}
              className="px-1.5 py-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Expand className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
