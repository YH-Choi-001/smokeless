import { buildFieldGeometry, getFieldSpec } from '@rcj/field-specs';
import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import { useAppStore } from '../state/store';
import { Ball } from './Ball';
import { Cameras } from './Cameras';
import { FieldMeshes } from './FieldMeshes';
import { Robots } from './Robots';

export function FieldScene() {
  const edition = useAppStore((s) => s.config.fieldEdition);
  const ballType = useAppStore((s) => s.config.ballType);
  const ruleSet = useAppStore((s) => s.config.ruleSet);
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
      <Cameras view={view} field={field} />
      <FieldMeshes field={field} />
      <Ball type={ballType} />
      <Robots ball={ballType} ruleSet={ruleSet} />
    </Canvas>
  );
}
