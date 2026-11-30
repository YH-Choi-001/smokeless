import type { FieldGeometry } from '@rcj/field-specs';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { MOUSE, type OrthographicCamera as ThreeOrthographicCamera } from 'three';
import { useProgramStore } from '../programs/programStore';
import type { ViewMode } from '../state/store';
import { CODE_PANEL_PX } from '../ui/code/CodePanel';

const MARGIN = 0.15;
/** Screen width (px) covered by the control panel on the left; the 2D view fits beside it. */
const PANEL_PX = 312;

/**
 * 3D: perspective camera with orbit/pan/zoom. 2D: top-down orthographic camera with +X to the
 * right and −Z up, pan and zoom only (CLAUDE.md R7). Switching views never touches the sim.
 */
export function Cameras({ view, field }: { view: ViewMode; field: FieldGeometry }) {
  return view === '3d' ? <Perspective3D /> : <TopDown2D field={field} />;
}

function Perspective3D() {
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 1.9, 2.3]} fov={45} near={0.01} far={50} />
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
