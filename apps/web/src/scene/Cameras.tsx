import type { FieldGeometry } from '@rcj/field-specs';
import { RobotField, SnapshotIndex, robotOffset } from '@rcj/protocol';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { MOUSE, Vector3, type OrthographicCamera as ThreeOrthographicCamera } from 'three';
import { useProgramStore } from '../programs/programStore';
import { frames } from '../sim/frames';
import { useAppStore, type ViewMode } from '../state/store';
import { CODE_PANEL_PX } from '../ui/code/CodePanel';
import { useCamera, type CameraPreset } from './cameraStore';

const MARGIN = 0.15;
/** Screen width (px) covered by the control panel on the left; the 2D view fits beside it. */
const PANEL_PX = 312;
/** Time to glide to a new preset (s). */
const GLIDE_S = 0.6;
const FOV_DEG = 45;
const TAN_HALF_FOV = Math.tan((FOV_DEG * Math.PI) / 360);

/**
 * 3D: perspective camera with orbit/pan/zoom and presets. 2D: top-down orthographic camera with
 * +X to the right and −Z up, pan and zoom only (CLAUDE.md R7). Switching views never touches the
 * sim.
 */
export function Cameras({
  view,
  field,
  yellowSide,
}: {
  view: ViewMode;
  field: FieldGeometry;
  yellowSide: 1 | -1;
}) {
  // "Fit" in 2D re-creates the camera, undoing any pan and zoom.
  const nonce = useCamera((s) => s.nonce);
  return view === '3d' ? (
    <Perspective3D field={field} yellowSide={yellowSide} />
  ) : (
    <TopDown2D key={nonce} field={field} />
  );
}

/** Where a followed object is now (null: not following, or it is not on the field). */
function followPoint(preset: CameraPreset, out: Vector3): Vector3 | null {
  const snap = frames().latest;
  if (!snap) return null;
  if (preset === 'robot') {
    const r = robotOffset(useAppStore.getState().selectedSlot);
    if (snap[r + RobotField.present] === 1) {
      return out.set(snap[r + RobotField.x]!, 0, snap[r + RobotField.z]!);
    }
  }
  if (preset === 'ball' || preset === 'robot') {
    const p = SnapshotIndex.ballPos;
    return out.set(snap[p]!, 0, snap[p + 2]!);
  }
  return null;
}

/**
 * Camera position and target of a preset; follow presets are relative to `at`. The fixed views
 * are framed in the part of the canvas the control panel does not cover (`left` px).
 */
function presetPose(
  preset: CameraPreset,
  field: FieldGeometry,
  yellowSide: 1 | -1,
  at: Vector3,
  size: { width: number; height: number },
  left: number,
): { pos: Vector3; target: Vector3 } {
  const L = field.innerLength;
  switch (preset) {
    case 'side': {
      const pos = new Vector3(0, 0.78 * L, 0.95 * L);
      // Metres per pixel at the target, to aim at the middle of the uncovered area.
      const mpp = (2 * pos.length() * TAN_HALF_FOV) / size.height;
      const dx = -(left / 2) * mpp;
      return { pos: pos.setX(dx), target: new Vector3(dx, 0, 0) };
    }
    case 'top': {
      const mpp = Math.max(
        (L + 2 * MARGIN) / Math.max(1, size.width - left),
        (field.innerWidth + 2 * MARGIN) / size.height,
      );
      const height = (mpp * size.height) / (2 * TAN_HALF_FOV);
      const dx = -(left / 2) * mpp;
      return { pos: new Vector3(dx, height, 0.001), target: new Vector3(dx, 0, 0) };
    }
    case 'blueEnd':
    case 'yellowEnd': {
      const side = preset === 'yellowEnd' ? yellowSide : -yellowSide;
      return {
        pos: new Vector3(side * (L / 2 + 0.45), 0.75, 0),
        target: new Vector3(-side * 0.25, 0, 0),
      };
    }
    case 'ball':
      return { pos: at.clone().add(new Vector3(0, 0.75, 0.9)), target: at.clone() };
    case 'robot':
      return { pos: at.clone().add(new Vector3(0, 0.55, 0.7)), target: at.clone() };
  }
}

const ease = (u: number) => u * u * (3 - 2 * u);

/** The part of drei's OrbitControls the presets drive. */
interface Orbit {
  target: Vector3;
  update(): void;
}

function Perspective3D({ field, yellowSide }: { field: FieldGeometry; yellowSide: 1 | -1 }) {
  const preset = useCamera((s) => s.preset);
  const nonce = useCamera((s) => s.nonce);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Orbit | null;
  const size = useThree((s) => s.size);
  const left = size.width > 2 * PANEL_PX ? PANEL_PX : 0;
  const glide = useRef<{
    fromPos: Vector3;
    toPos: Vector3;
    fromTarget: Vector3;
    toTarget: Vector3;
    u: number;
  } | null>(null);
  const followed = useRef<Vector3 | null>(null);
  const scratch = useRef(new Vector3());
  const delta = useRef(new Vector3());

  useEffect(() => {
    if (!controls) return;
    const at = followPoint(preset, new Vector3()) ?? new Vector3();
    const goal = presetPose(preset, field, yellowSide, at, size, left);
    glide.current = {
      fromPos: camera.position.clone(),
      toPos: goal.pos,
      fromTarget: controls.target.clone(),
      toTarget: goal.target,
      u: 0,
    };
    followed.current = null;
    // Re-frame on a preset choice (nonce) or a field change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, nonce, controls, field]);

  useFrame((_, dt) => {
    if (!controls) return;
    const now = followPoint(preset, scratch.current);
    const g = glide.current;
    if (g) {
      if (now) {
        // Keep gliding towards the moving object.
        delta.current.copy(now).sub(g.toTarget);
        g.toTarget.add(delta.current);
        g.toPos.add(delta.current);
      }
      g.u = Math.min(1, g.u + dt / GLIDE_S);
      const e = ease(g.u);
      camera.position.lerpVectors(g.fromPos, g.toPos, e);
      controls.target.lerpVectors(g.fromTarget, g.toTarget, e);
      controls.update();
      if (g.u >= 1) glide.current = null;
      if (now) followed.current = (followed.current ?? new Vector3()).copy(now);
      return;
    }
    if (now && followed.current) {
      // Follow: move camera and target with the object; orbiting around it still works.
      delta.current.copy(now).sub(followed.current);
      camera.position.add(delta.current);
      controls.target.add(delta.current);
      controls.update();
      followed.current.copy(now);
    }
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 1.9, 2.3]} fov={FOV_DEG} near={0.01} far={50} />
      <OrbitControls
        makeDefault
        target={[0, 0, 0]}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={0.2}
        maxDistance={8}
      />
    </>
  );
}

function TopDown2D({ field }: { field: FieldGeometry }) {
  const ref = useRef<ThreeOrthographicCamera>(null);
  const size = useThree((s) => s.size);
  const codeOpen = useProgramStore((s) => s.panelOpen);
  const left = size.width > 2 * PANEL_PX ? PANEL_PX : 0;
  const right = codeOpen && size.width > left + CODE_PANEL_PX + 300 ? CODE_PANEL_PX + 12 : 0;
  const zoom = Math.min(
    (size.width - left - right) / (field.innerLength + 2 * MARGIN),
    size.height / (field.innerWidth + 2 * MARGIN),
  );
  // Shift the view so the field is centred in the area between the panels.
  const offsetX = (right - left) / 2 / zoom;

  useEffect(() => {
    const cam = ref.current;
    if (!cam) return;
    cam.zoom = zoom;
    cam.updateProjectionMatrix();
  }, [zoom]);

  return (
    <>
      <OrthographicCamera
        ref={ref}
        makeDefault
        position={[offsetX, 5, 0]}
        up={[0, 0, -1]}
        near={0.01}
        far={20}
      />
      <OrbitControls
        makeDefault
        target={[offsetX, 0, 0]}
        enableRotate={false}
        screenSpacePanning
        mouseButtons={{ LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }}
      />
    </>
  );
}
