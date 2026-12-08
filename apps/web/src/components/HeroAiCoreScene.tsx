'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Generates a soft circular luminous sprite texture in memory (zero network asset requests).
 */
function createGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(110, 231, 183, 0.85)');
  grad.addColorStop(0.65, 'rgba(16, 185, 129, 0.25)');
  grad.addColorStop(1, 'rgba(6, 18, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Interactive 3D Three.js WebGL scene for the Hero:
 * - Floating glowing AI Neural Core (wireframe icosahedron + translucent nucleus + double gyroscopic rings)
 * - Connected orbital AI nodes + dynamic neural edges
 * - Multi-depth floating luminous particles (emerald, teal, warm amber)
 * - Floating background polyhedra with cursor tilt & scroll parallax
 * - Graceful Canvas2D fallback if WebGL is unavailable, plus automatic visibility & reduced-motion pause.
 */
export function HeroAiCoreScene() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isNarrowOrLowPower =
      window.innerWidth < 768 ||
      (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4);

    let rafId = 0;
    let isVisible = true;
    let isTabVisible = typeof document !== 'undefined' ? !document.hidden : true;
    let disposed = false;

    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.targetY = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 },
    );
    observer.observe(container);

    // Probe WebGL support silently first so Three.js never emits console.error when WebGL is disabled
    const probeCanvas = document.createElement('canvas');
    const probeContext =
      probeCanvas.getContext('webgl2', {
        alpha: true,
        antialias: !isNarrowOrLowPower,
        powerPreference: 'high-performance',
      }) ||
      probeCanvas.getContext('webgl', {
        alpha: true,
        antialias: !isNarrowOrLowPower,
        powerPreference: 'high-performance',
      });

    let renderer: THREE.WebGLRenderer | null = null;
    if (probeContext) {
      try {
        renderer = new THREE.WebGLRenderer({
          canvas: probeCanvas,
          context: probeContext,
          alpha: true,
          antialias: !isNarrowOrLowPower,
          powerPreference: 'high-performance',
        });
      } catch {
        renderer = null;
      }
    }

    if (!renderer) {
      // Lightweight Canvas2D fallback preserving continuous AI constellation motion
      const canvas = document.createElement('canvas');
      canvas.className = 'h-full w-full block';
      container.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      const count = isNarrowOrLowPower ? 36 : 68;
      const nodes = Array.from({ length: count }, (_, i) => ({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.0005,
        vy: (Math.random() - 0.5) * 0.0005,
        r: 1.5 + (i % 3) * 0.8,
      }));

      const resize2d = () => {
        const w = container.clientWidth || 1200;
        const h = container.clientHeight || 720;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize2d();
      window.addEventListener('resize', resize2d);

      const draw2d = (t: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(draw2d);
        if ((!isVisible || !isTabVisible) && t > 100) return;
        if (!ctx) return;

        const w = container.clientWidth || 1200;
        const h = container.clientHeight || 720;
        ctx.clearRect(0, 0, w, h);

        const cx = w * (w >= 1024 ? 0.72 : 0.5) + pointer.x * 16;
        const cy = h * 0.38 - pointer.y * 12;
        const coreR = Math.min(w, h) * 0.16;

        // Core orbital rings
        ctx.save();
        ctx.translate(cx, cy);
        for (let rIdx = 0; rIdx < 2; rIdx++) {
          ctx.save();
          ctx.rotate((t * 0.00025 * (rIdx === 0 ? 1 : -1)) + rIdx * 0.8);
          ctx.strokeStyle = rIdx === 0 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(45, 212, 191, 0.25)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(0, 0, coreR * (1.2 + rIdx * 0.35), coreR * 0.48, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        for (const n of nodes) {
          if (!prefersReduced) {
            n.x = (n.x + n.vx + 1) % 1;
            n.y = (n.y + n.vy + 1) % 1;
          }
        }

        for (let i = 0; i < nodes.length; i++) {
          const ax = nodes[i].x * w;
          const ay = nodes[i].y * h;
          ctx.fillStyle = i % 5 === 0 ? 'rgba(251, 191, 36, 0.7)' : 'rgba(52, 211, 153, 0.75)';
          ctx.beginPath();
          ctx.arc(ax, ay, nodes[i].r, 0, Math.PI * 2);
          ctx.fill();
          for (let j = i + 1; j < nodes.length; j++) {
            const bx = nodes[j].x * w;
            const by = nodes[j].y * h;
            const dist = Math.hypot(ax - bx, ay - by);
            if (dist < 140) {
              ctx.strokeStyle = `rgba(45, 212, 191, ${(1 - dist / 140) * 0.18})`;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
              ctx.stroke();
            }
          }
        }
        if (prefersReduced) cancelAnimationFrame(rafId);
      };
      rafId = requestAnimationFrame(draw2d);

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        observer.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('resize', resize2d);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        canvas.remove();
      };
    }

    // Full Three.js WebGL Scene
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isNarrowOrLowPower ? 1.35 : 1.75));
    renderer.setSize(container.clientWidth || 1200, container.clientHeight || 720);
    renderer.domElement.className = 'h-full w-full block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || 1200) / Math.max(container.clientHeight || 720, 1),
      0.1,
      100,
    );
    camera.position.set(0, 0.25, 11.5);

    const disposables: Array<{ dispose: () => void }> = [];

    // Lighting
    const ambient = new THREE.AmbientLight('#99f6e4', 0.85);
    const emeraldLight = new THREE.PointLight('#10b981', 3.4, 24);
    emeraldLight.position.set(4, 3, 5);
    const tealLight = new THREE.PointLight('#2dd4bf', 2.4, 20);
    tealLight.position.set(-5, -2, 4);
    const amberAccent = new THREE.PointLight('#fbbf24', 1.2, 16);
    amberAccent.position.set(0, 5, 2);
    scene.add(ambient, emeraldLight, tealLight, amberAccent);

    // 1) Interactive AI Intelligent Core positioned behind/beside hero content
    const coreGroup = new THREE.Group();
    const updateCoreOffset = () => {
      const w = container.clientWidth || 1200;
      if (w >= 1024) {
        coreGroup.position.set(3.25, 0.85, 0);
        coreGroup.scale.setScalar(1.02);
      } else if (w >= 640) {
        coreGroup.position.set(0, 1.45, -1.2);
        coreGroup.scale.setScalar(0.85);
      } else {
        coreGroup.position.set(0, 1.8, -2);
        coreGroup.scale.setScalar(0.72);
      }
    };
    updateCoreOffset();
    scene.add(coreGroup);

    const outerGeo = new THREE.IcosahedronGeometry(1.65, 1);
    const outerEdgesGeo = new THREE.EdgesGeometry(outerGeo);
    const outerEdgeMat = new THREE.LineBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.62,
    });
    const outerWire = new THREE.LineSegments(outerEdgesGeo, outerEdgeMat);
    coreGroup.add(outerWire);
    disposables.push(outerGeo, outerEdgesGeo, outerEdgeMat);

    const innerGeo = new THREE.OctahedronGeometry(0.92, 1);
    const innerMat = new THREE.MeshStandardMaterial({
      color: '#059669',
      emissive: '#0d9488',
      emissiveIntensity: 0.75,
      metalness: 0.45,
      roughness: 0.2,
      wireframe: true,
      transparent: true,
      opacity: 0.82,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerCore);
    disposables.push(innerGeo, innerMat);

    // Glowing heart crystal
    const heartGeo = new THREE.IcosahedronGeometry(0.42, 0);
    const heartMat = new THREE.MeshBasicMaterial({
      color: '#a7f3d0',
      transparent: true,
      opacity: 0.78,
    });
    const heartMesh = new THREE.Mesh(heartGeo, heartMat);
    coreGroup.add(heartMesh);
    disposables.push(heartGeo, heartMat);

    // Dual tilted gyroscopic orbital rings
    const ring1Geo = new THREE.TorusGeometry(2.3, 0.018, 12, 96);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: '#2dd4bf',
      transparent: true,
      opacity: 0.48,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.set(Math.PI / 3, 0.25, 0);
    coreGroup.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(2.75, 0.015, 12, 96);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.32,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.set(-Math.PI / 4, -0.45, 0.5);
    coreGroup.add(ring2);
    disposables.push(ring1Geo, ring1Mat, ring2Geo, ring2Mat);

    // Orbiting luminous AI data nodes + synaptic web lines
    const orbitNodeGeo = new THREE.SphereGeometry(0.068, 10, 10);
    const orbitNodeMat = new THREE.MeshBasicMaterial({ color: '#6ee7b7' });
    const orbitGoldMat = new THREE.MeshBasicMaterial({ color: '#fcd34d' });
    disposables.push(orbitNodeGeo, orbitNodeMat, orbitGoldMat);

    const orbitNodes: Array<{ mesh: THREE.Mesh; radius: number; speed: number; phase: number; tilt: number }> = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(orbitNodeGeo, i % 3 === 0 ? orbitGoldMat : orbitNodeMat);
      const radius = 2.0 + (i % 3) * 0.42;
      orbitNodes.push({
        mesh: m,
        radius,
        speed: 0.35 + (i % 4) * 0.14,
        phase: (i * Math.PI * 2) / 8,
        tilt: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 3) * 0.25),
      });
      coreGroup.add(m);
    }

    // Dynamic connecting lines between orbiting nodes and core center
    const linePositions = new Float32Array(8 * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.35,
    });
    const nodeConnections = new THREE.LineSegments(lineGeo, lineMat);
    coreGroup.add(nodeConnections);
    disposables.push(lineGeo, lineMat);

    // 2) Secondary floating 3D geometric polyhedra drifting across depth
    const polyShapes: Array<{ mesh: THREE.LineSegments; basePos: THREE.Vector3; speed: number; phase: number }> = [];
    const shapeSeeds = [
      { pos: [-5.4, 2.3, -2.5], size: 0.65, speed: 0.22 },
      { pos: [-4.6, -2.4, -1.8], size: 0.5, speed: 0.28 },
      { pos: [5.6, -2.1, -3.2], size: 0.72, speed: 0.18 },
      { pos: [0.4, -3.2, -3.6], size: 0.46, speed: 0.31 },
      { pos: [-1.8, 3.3, -4.0], size: 0.55, speed: 0.24 },
    ];
    for (let i = 0; i < shapeSeeds.length; i++) {
      const s = shapeSeeds[i];
      const baseG =
        i % 2 === 0
          ? new THREE.OctahedronGeometry(s.size, 0)
          : new THREE.IcosahedronGeometry(s.size, 0);
      const edgeG = new THREE.EdgesGeometry(baseG);
      const edgeM = new THREE.LineBasicMaterial({
        color: i % 3 === 0 ? '#2dd4bf' : '#10b981',
        transparent: true,
        opacity: 0.28,
      });
      const mesh = new THREE.LineSegments(edgeG, edgeM);
      mesh.position.set(s.pos[0], s.pos[1], s.pos[2]);
      scene.add(mesh);
      polyShapes.push({
        mesh,
        basePos: new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]),
        speed: s.speed,
        phase: i * 1.3,
      });
      disposables.push(baseG, edgeG, edgeM);
    }

    // 3) Multi-depth luminous particles
    const particleCount = isNarrowOrLowPower ? 220 : 540;
    const pPositions = new Float32Array(particleCount * 3);
    const pColors = new Float32Array(particleCount * 3);
    const pBaseY = new Float32Array(particleCount);
    const palette = [
      new THREE.Color('#34d399'),
      new THREE.Color('#2dd4bf'),
      new THREE.Color('#a7f3d0'),
      new THREE.Color('#fbbf24'),
    ];
    for (let i = 0; i < particleCount; i++) {
      const x = (Math.random() - 0.5) * 24;
      const y = (Math.random() - 0.5) * 14;
      const z = -Math.random() * 10 + 1.5;
      pPositions[i * 3] = x;
      pPositions[i * 3 + 1] = y;
      pPositions[i * 3 + 2] = z;
      pBaseY[i] = y;
      const col = palette[i % 11 === 0 ? 3 : i % 3];
      pColors[i * 3] = col.r;
      pColors[i * 3 + 1] = col.g;
      pColors[i * 3 + 2] = col.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    const glowTexture = createGlowTexture();
    const particleMat = new THREE.PointsMaterial({
      size: isNarrowOrLowPower ? 0.14 : 0.12,
      vertexColors: true,
      map: glowTexture || undefined,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particleField = new THREE.Points(particleGeo, particleMat);
    scene.add(particleField);
    disposables.push(particleGeo, particleMat);
    if (glowTexture) disposables.push(glowTexture);

    // Resize handler
    const onResize = () => {
      if (!renderer || !container) return;
      const w = container.clientWidth || 1200;
      const h = Math.max(container.clientHeight || 720, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updateCoreOffset();
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      if ((!isVisible || !isTabVisible) && clock.elapsedTime > 0.1) return;

      const t = prefersReduced ? 0.5 : clock.getElapsedTime();
      const scrollRatio = Math.min(window.scrollY / 900, 1.5);

      pointer.x += (pointer.targetX - pointer.x) * 0.05;
      pointer.y += (pointer.targetY - pointer.y) * 0.05;

      // Animate central AI core with cursor tilt & scroll rotation
      coreGroup.rotation.y = t * 0.22 + pointer.x * 0.35 + scrollRatio * 0.65;
      coreGroup.rotation.x = Math.sin(t * 0.3) * 0.14 + pointer.y * 0.22 + scrollRatio * 0.25;
      outerWire.rotation.z = t * 0.12;
      innerCore.rotation.y = -t * 0.38;
      innerCore.rotation.x = t * 0.24;
      const pulse = 1 + Math.sin(t * 1.9) * 0.06;
      heartMesh.scale.setScalar(pulse);
      ring1.rotation.z = t * 0.45;
      ring2.rotation.z = -t * 0.34;

      // Update orbiting AI nodes & connection lines
      const posAttr = lineGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < orbitNodes.length; i++) {
        const node = orbitNodes[i];
        const a = t * node.speed + node.phase;
        const nx = Math.cos(a) * node.radius;
        const ny = Math.sin(a) * Math.sin(node.tilt) * node.radius * 0.72;
        const nz = Math.sin(a) * Math.cos(node.tilt) * node.radius;
        node.mesh.position.set(nx, ny, nz);

        posAttr.setXYZ(i * 2, 0, 0, 0);
        posAttr.setXYZ(i * 2 + 1, nx, ny, nz);
      }
      posAttr.needsUpdate = true;

      // Drift floating geometric polyhedra
      for (const s of polyShapes) {
        s.mesh.rotation.x = t * s.speed + s.phase;
        s.mesh.rotation.y = t * s.speed * 1.3;
        s.mesh.position.y = s.basePos.y + Math.sin(t * 0.7 + s.phase) * 0.35 + scrollRatio * 0.85;
        s.mesh.position.x = s.basePos.x + pointer.x * 0.35;
      }

      // Multi-depth subtle particle motion + camera parallax
      particleField.rotation.y = t * 0.025 + pointer.x * 0.06;
      particleField.rotation.x = pointer.y * 0.04;
      const pAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        pAttr.setY(i, pBaseY[i] + Math.sin(t * 0.4 + i * 0.37) * 0.28);
      }
      pAttr.needsUpdate = true;

      camera.position.x += (pointer.x * 0.45 - camera.position.x) * 0.04;
      camera.position.y += (0.25 + pointer.y * 0.25 - scrollRatio * 0.65 - camera.position.y) * 0.04;
      camera.lookAt(0, 0, 0);

      renderer!.render(scene, camera);

      if (prefersReduced) {
        cancelAnimationFrame(rafId);
      }
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          // ignore
        }
      }
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    />
  );
}
