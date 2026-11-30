import { buildFieldGeometry, getFieldSpec } from '@rcj/field-specs';
import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import { useReplay } from '../replay/player';
import { useAppStore } from '../state/store';
import { Ball } from './Ball';
import { Cameras } from './Cameras';
import { FieldMeshes } from './FieldMeshes';
import { Robots } from './Robots';

export function FieldScene() {
  // A replay is drawn on the field, ball and robots it was recorded with.
  const replayConfig = useReplay((s) => s.header?.simConfig ?? null);
  const liveConfig = useAppStore((s) => s.config);
  const { fieldEdition: edition, ballType, ruleSet } = replayConfig ?? liveConfig;
  const view = useAppStore((s) => s.view);
  const field = useMemo(() => buildFieldGeometry(getFieldSpec(edition)), [edition]);

  return (
    <Canvas shadows="percentage" dpr={[1, 2]} className="absolute inset-0">
      <color attach="background" args={['#1b1d21']} />
      <hemisphereLight args={['#ffffff', '#3a3a3a', 1.2]} />
      <directionalLight
        position={[1.2, 3, 1.6]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-1.6}
        shadow-camera-right={1.6}
        shadow-camera-top={1.2}
        shadow-camera-bottom={-1.2}
      />
      <Cameras view={view} field={field} yellowSide={getFieldSpec(edition).yellowGoalSide} />
      <FieldMeshes field={field} />
      <Ball type={ballType} />
      <Robots ball={ballType} ruleSet={ruleSet} />
    </Canvas>
  );
}
