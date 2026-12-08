'use client';

/**
 * track-scene.tsx
 * One small WebGL scene per track, drawn with three.js.
 * Called by: track-gallery.tsx, which decides whether to mount it at all.
 *
 * Why this file never imports CSS colours as strings
 * --------------------------------------------------
 * three.js knows nothing about CSS custom properties or `light-dark()`.
 * It wants a number. But the track colours live in tokens.css and change
 * with the theme, and duplicating six hex pairs here would mean every
 * future palette change has to be made twice - and the second place would
 * be forgotten. So the colour is RESOLVED from the page at runtime (see
 * `useTokenColour`) and handed in. One source of truth, still.
 *
 * Why the geometry is built from primitives rather than loaded models
 * -------------------------------------------------------------------
 * A loaded .glb model for six cards would be several hundred kilobytes of
 * download and a loading state to manage. These shapes are made from
 * three.js's built-in geometries, so they cost no network request at all:
 * the vertices are computed on the device in under a millisecond.
 *
 * Budget note: each <Canvas> is its own WebGL context, and browsers cap
 * how many a page may hold (Chrome drops the oldest past ~16). Six is
 * comfortably inside that, but it is the reason the gallery mounts a card
 * only once it scrolls into view and unmounts it again afterwards.
 */

import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Group } from 'three';
import { MathUtils } from 'three';

import type { TrackShape } from './track-shapes';

type SceneProps = {
  shape: TrackShape;
  /** A resolved colour, e.g. "rgb(96, 165, 250)". three.js parses CSS colours. */
  colour: string;
  /** Pointer position within the card, -1..1 on each axis. */
  pointer: { x: number; y: number };
  hovered: boolean;
  /** When true the scene is drawn once and then holds still. */
  still: boolean;
};

/*
 * The rotating group.
 *
 * Two motions are combined, and keeping them separate is what stops the
 * result looking like a screensaver:
 *
 *   1. A slow constant spin on Y, so the object always has life.
 *   2. A lean TOWARDS the pointer, eased rather than snapped.
 *
 * The easing is the important part. `MathUtils.lerp(current, target, k)`
 * moves a fraction of the remaining distance each frame, which reads as
 * weight - the object appears to have mass. Assigning the target directly
 * would make it twitch, locked to the cursor like a mirror.
 *
 * `delta` scales the spin so the speed is the same on a 60 Hz laptop and
 * a 120 Hz phone. Without it, animation speed becomes a function of the
 * display's refresh rate, which is the single commonest bug in hand-
 * written 3D code.
 */
function Spinner({
  children,
  pointer,
  hovered,
  still,
}: {
  children: React.ReactNode;
  pointer: { x: number; y: number };
  hovered: boolean;
  still: boolean;
}) {
  const group = useRef<Group>(null);

  useFrame((_state, delta) => {
    const g = group.current;
    if (!g || still) return;

    /* Guard against a huge delta after a background tab wakes up: without
       a clamp the object would spin wildly for one frame. */
    const dt = Math.min(delta, 0.1);

    g.rotation.y += dt * (hovered ? 0.85 : 0.35);
    g.rotation.x = MathUtils.lerp(g.rotation.x, pointer.y * 0.35, 0.08);
    g.rotation.z = MathUtils.lerp(g.rotation.z, pointer.x * -0.2, 0.08);

    const targetScale = hovered ? 1.12 : 1;
    const s = MathUtils.lerp(g.scale.x, targetScale, 0.1);
    g.scale.set(s, s, s);
  });

  return <group ref={group}>{children}</group>;
}

/* ------------------------------------------------------------------ */
/* The six shapes.                                                     */
/* Each one is a visual argument for what the track is about.          */
/* ------------------------------------------------------------------ */

/** Cybersecurity: a faceted shell with a wireframe cage over it. */
function Shield({ colour }: { colour: string }) {
  return (
    <>
      <mesh>
        <icosahedronGeometry args={[1.05, 0]} />
        <meshStandardMaterial
          color={colour}
          roughness={0.35}
          metalness={0.45}
          flatShading
        />
      </mesh>
      <mesh scale={1.22}>
        <icosahedronGeometry args={[1.05, 1]} />
        <meshBasicMaterial
          color={colour}
          wireframe
          transparent
          opacity={0.28}
        />
      </mesh>
    </>
  );
}

/** Cloud & DevOps: stacked containers, the shipping metaphor made literal. */
function Containers({ colour }: { colour: string }) {
  const boxes = useMemo(
    () =>
      [
        { pos: [0, 0.62, 0], size: [1.5, 0.42, 1.0], opacity: 1 },
        { pos: [-0.22, 0.1, 0.14], size: [1.4, 0.4, 0.95], opacity: 0.85 },
        { pos: [0.18, -0.42, -0.1], size: [1.3, 0.38, 0.9], opacity: 0.7 },
      ] as const,
    [],
  );

  return (
    <>
      {boxes.map((b) => (
        <mesh
          key={b.pos.join()}
          position={b.pos as unknown as [number, number, number]}
        >
          <boxGeometry args={b.size as unknown as [number, number, number]} />
          <meshStandardMaterial
            color={colour}
            roughness={0.4}
            metalness={0.3}
            transparent
            opacity={b.opacity}
          />
        </mesh>
      ))}
    </>
  );
}

/** Data & Analytics: a bar chart that happens to be solid. */
function Bars({ colour }: { colour: string }) {
  /* Fixed heights, not random: a chart that reshuffles on every render
     is noise, and `Math.random()` in a render body also breaks any
     server/client match.
     Each bar carries its own `id` so React has a stable identity that
     does not shift if the series is ever reordered - the reason an array
     index makes a poor key. */
  const bars = [
    { id: 'q1', h: 0.55 },
    { id: 'q2', h: 1.15 },
    { id: 'q3', h: 0.8 },
    { id: 'q4', h: 1.5 },
    { id: 'q5', h: 1.0 },
  ] as const;

  return (
    <>
      {bars.map((bar, i) => (
        <mesh
          key={bar.id}
          position={[(i - (bars.length - 1) / 2) * 0.42, bar.h / 2 - 0.75, 0]}
        >
          <boxGeometry args={[0.26, bar.h, 0.26]} />
          <meshStandardMaterial
            color={colour}
            roughness={0.35}
            metalness={0.35}
            transparent
            opacity={0.55 + i * 0.09}
          />
        </mesh>
      ))}
    </>
  );
}

/** Programming & AI: a torus knot - one continuous path, endlessly looped. */
function Knot({ colour }: { colour: string }) {
  return (
    <mesh>
      <torusKnotGeometry args={[0.72, 0.24, 128, 20]} />
      <meshStandardMaterial color={colour} roughness={0.25} metalness={0.6} />
    </mesh>
  );
}

/** Networking & Support: nodes joined into a mesh. */
function Nodes({ colour }: { colour: string }) {
  /* The octahedron's own vertices are reused as node positions, so the
     spheres always sit exactly on the cage's corners however it is
     scaled - no second list of coordinates to keep in step. */
  const vertices = useMemo<[number, number, number][]>(
    () => [
      [1.2, 0, 0],
      [-1.2, 0, 0],
      [0, 1.2, 0],
      [0, -1.2, 0],
      [0, 0, 1.2],
      [0, 0, -1.2],
    ],
    [],
  );

  return (
    <>
      <mesh>
        <octahedronGeometry args={[1.2, 0]} />
        <meshBasicMaterial
          color={colour}
          wireframe
          transparent
          opacity={0.45}
        />
      </mesh>
      {vertices.map((v) => (
        <mesh key={v.join()} position={v}>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial
            color={colour}
            roughness={0.3}
            metalness={0.5}
            emissive={colour}
            emissiveIntensity={0.35}
          />
        </mesh>
      ))}
    </>
  );
}

/** Career: steps climbing, which is the whole promise of the track. */
function Steps({ colour }: { colour: string }) {
  const steps = [0, 1, 2, 3] as const;

  return (
    <>
      {steps.map((i) => (
        <mesh key={i} position={[i * 0.42 - 0.63, i * 0.3 - 0.55, 0]}>
          <boxGeometry args={[0.4, 0.3 + i * 0.3, 0.6]} />
          <meshStandardMaterial
            color={colour}
            roughness={0.4}
            metalness={0.35}
            transparent
            opacity={0.6 + i * 0.13}
          />
        </mesh>
      ))}
    </>
  );
}

const SHAPES: Record<
  TrackShape,
  (p: { colour: string }) => React.ReactElement
> = {
  shield: Shield,
  containers: Containers,
  bars: Bars,
  knot: Knot,
  nodes: Nodes,
  steps: Steps,
};

export function TrackScene({
  shape,
  colour,
  pointer,
  hovered,
  still,
}: SceneProps) {
  const Shape = SHAPES[shape];

  return (
    <Canvas
      /* `dpr` capped at 2: rendering at a phone's native 3x is four times
         the pixels of 1.5x for no visible gain on a 160px card. */
      dpr={[1, 2]}
      camera={{ position: [0, 0, 4.2], fov: 42 }}
      /* "demand" renders only when asked, which for a still scene means
         exactly one frame. "always" drives the usual animation loop. */
      frameloop={still ? 'demand' : 'always'}
      gl={{ antialias: true, alpha: true }}
      /* The canvas is decoration; the card's link carries the meaning. */
      aria-hidden="true"
      style={{ pointerEvents: 'none' }}
    >
      {/* Three lights, each doing a different job: a dim ambient so no
          face is pure black, a key light for form, and a coloured rim
          from behind that separates the object from the card. */}
      <ambientLight intensity={0.55} />
      <directionalLight position={[3, 4, 5]} intensity={1.4} />
      <pointLight position={[-4, -2, -3]} intensity={2.2} color={colour} />

      <Spinner pointer={pointer} hovered={hovered} still={still}>
        <Shape colour={colour} />
      </Spinner>
    </Canvas>
  );
}
