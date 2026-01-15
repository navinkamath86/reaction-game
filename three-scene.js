// three-scene.js
// Production-grade Three.js layer (visual-only).
// - Layered star galaxy + twinkle + drift
// - Nebula fog (procedural canvas texture)
// - Earth + clouds + atmosphere (stable)
// - Orbiting particles
// - Attempt “orbit memory” dots
// - Comet reward on new personal best
// - Focus mode slows background motion
// - Score moment kick synced from script.js

import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";

export const VIS_STATE = {
  IDLE: "IDLE",
  WAITING: "WAITING",
  READY: "READY",
  RESULT: "RESULT",
  ERROR: "ERROR",
};

const QUALITY_TINT = {
  neutral: new THREE.Color(0x3b82f6),
  ready: new THREE.Color(0x22c55e),
  elite: new THREE.Color(0x22d3ee),
  excellent: new THREE.Color(0x60a5fa),
  good: new THREE.Color(0x60a5fa),
  average: new THREE.Color(0xf59e0b),
  slow: new THREE.Color(0xef4444),
  false: new THREE.Color(0xef4444),
  bad: new THREE.Color(0xef4444),
};

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export class ThreeScene {
  constructor(canvas) {
    this.canvas = canvas;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      55,
      innerWidth / innerHeight,
      0.1,
      600
    );
    this.camera.position.set(0, 0.25, 12);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setClearColor(0x000000, 0);

    window.addEventListener("resize", () => this.resize());

    // Lights (no sun mesh)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.22));
    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    this.keyLight.position.set(6, 4, 6);
    this.scene.add(this.keyLight);

    // motion factors
    this.focusFactor = 1;
    this.clock = new THREE.Clock();

    // mouse parallax (gentle)
    this.mouse = new THREE.Vector2(0, 0);
    window.addEventListener("mousemove", (e) => {
      this.mouse.x = (e.clientX / innerWidth - 0.5) * 0.35;
      this.mouse.y = (e.clientY / innerHeight - 0.5) * 0.35;
    });

    // Build scene
    this.createNebula();
    this.createGalaxy();
    this.createPlanets();
    this.createEarth();
    this.createOrbitingParticles();
    this.createAttemptMemory();
    this.createComets();

    // state
    this.state = VIS_STATE.IDLE;
    this.tint = QUALITY_TINT.neutral.clone();
    this.targetTint = QUALITY_TINT.neutral.clone();

    // score moment kick
    this.kick = 0;

    this.animate();
  }

  setState(s) {
    this.state = s;
  }

  setFocusMode(on) {
    this.focusFactor = on ? 0.55 : 1;
  }

  setQuality(key) {
    this.targetTint = (QUALITY_TINT[key] || QUALITY_TINT.neutral).clone();
  }

  scoreMomentKick() {
    // a short impulse used to slightly pulse earth/atmo/orbits
    this.kick = 1;
  }

  fakeGoPulse() {
    // subtle micro pulse on atmosphere (does NOT start timer)
    this.kick = Math.max(this.kick, 0.5);
  }

  /* ---------------- Nebula ---------------- */
  createNebula() {
    const tex = this.makeNebulaTexture(1024, 512);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(40, 20);
    this.nebula = new THREE.Mesh(geo, mat);
    this.nebula.position.set(0, 0.5, -25);
    this.scene.add(this.nebula);
  }

  makeNebulaTexture(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");

    // base gradient
    const g = ctx.createRadialGradient(
      w * 0.55,
      h * 0.45,
      40,
      w * 0.55,
      h * 0.45,
      Math.max(w, h) * 0.7
    );
    g.addColorStop(0, "rgba(96,165,250,0.55)");
    g.addColorStop(0.35, "rgba(167,139,250,0.22)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // soft clouds
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 20 + Math.random() * 120;
      const a = 0.02 + Math.random() * 0.06;
      const gg = ctx.createRadialGradient(x, y, 0, x, y, r);
      gg.addColorStop(0, `rgba(34,211,238,${a})`);
      gg.addColorStop(0.5, `rgba(96,165,250,${a * 0.7})`);
      gg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  /* ---------------- Galaxy ---------------- */
  createGalaxy() {
    this.starLayers = [];
    this.twinkle = [];

    const layers = [
      { count: 1800, size: 1.0, opacity: 0.9, color: 0xffffff, radius: 160 },
      { count: 1300, size: 0.75, opacity: 0.7, color: 0x9ecbff, radius: 240 },
      { count: 900, size: 0.55, opacity: 0.55, color: 0xa78bfa, radius: 320 },
    ];

    layers.forEach((L, idx) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(L.count * 3);
      const phase = new Float32Array(L.count);
      const amp = new Float32Array(L.count);

      for (let i = 0; i < L.count; i++) {
        const r = L.radius + Math.random() * 80;
        const t = Math.random() * Math.PI * 2;
        const p = Math.acos(2 * Math.random() - 1);

        pos[i * 3 + 0] = r * Math.sin(p) * Math.cos(t);
        pos[i * 3 + 1] = r * Math.sin(p) * Math.sin(t);
        pos[i * 3 + 2] = r * Math.cos(p);

        phase[i] = Math.random() * Math.PI * 2;
        amp[i] = 0.1 + Math.random() * 0.18;
      }

      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));

      const mat = new THREE.PointsMaterial({
        size: L.size,
        color: L.color,
        transparent: true,
        opacity: L.opacity,
        depthWrite: false,
      });

      const pts = new THREE.Points(geo, mat);
      this.scene.add(pts);

      this.starLayers.push(pts);
      this.twinkle.push({
        mat,
        phase,
        amp,
        base: L.opacity,
        speed: 0.7 + idx * 0.35,
      });
    });
  }

  /* ---------------- Background Planets ---------------- */
  createPlanets() {
    this.planets = [];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.SphereGeometry(0.9 + Math.random() * 0.9, 32, 32);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color().setHSL(Math.random(), 0.55, 0.45),
        roughness: 0.92,
        metalness: 0.02,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(
        (Math.random() - 0.5) * 70,
        (Math.random() - 0.5) * 28,
        -80 - Math.random() * 120
      );
      this.scene.add(m);
      this.planets.push(m);
    }
  }

  /* ---------------- Earth ---------------- */
  createEarth() {
    const r = 2.9,
      seg = 96;

    this.earthMat = new THREE.MeshStandardMaterial({
      color: 0x0b3d91,
      roughness: 0.86,
      metalness: 0.05,
    });

    this.earth = new THREE.Mesh(
      new THREE.SphereGeometry(r, seg, seg),
      this.earthMat
    );
    this.scene.add(this.earth);

    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(r + 0.06, seg, seg),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.14,
        roughness: 1,
      })
    );
    this.scene.add(this.clouds);

    this.atmoMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(r + 0.22, seg, seg),
      this.atmoMat
    );
    this.scene.add(this.atmosphere);
  }

  /* ---------------- Orbiting particles ---------------- */
  createOrbitingParticles() {
    this.orbits = [];
    this.orbitSpeed = 0.018;

    const geo = new THREE.IcosahedronGeometry(0.09, 0);
    this.orbitMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      metalness: 0.6,
      roughness: 0.32,
      emissive: 0x1e3a8a,
      emissiveIntensity: 0.35,
    });

    for (let band = 0; band < 2; band++) {
      const group = new THREE.Group();
      const radius = 3.95 + band * 0.55;
      const n = 14;

      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const m = new THREE.Mesh(geo, this.orbitMat);
        m.position.set(
          Math.cos(a) * radius,
          Math.sin(a * 0.5) * 0.42,
          Math.sin(a) * radius
        );
        group.add(m);
      }

      group.rotation.x = Math.random() * Math.PI;
      this.scene.add(group);
      this.orbits.push(group);
    }
  }

  /* ---------------- Attempt “orbit memory” ---------------- */
  createAttemptMemory() {
    this.attemptDots = new THREE.Group();
    this.scene.add(this.attemptDots);

    this.attemptGeo = new THREE.SphereGeometry(0.07, 14, 14);
    this.attemptMat = new THREE.MeshBasicMaterial({
      color: 0x9ca3af,
      transparent: true,
      opacity: 0.9,
    });
    this.bestMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 1.0,
    });

    this.attemptCount = 0;
    this.attemptRadius = 4.9;
  }

  onNewAttempt(reactionMs, isBest) {
    // false start: reactionMs = null
    this.attemptCount++;
    const idx = this.attemptCount;

    const dot = new THREE.Mesh(
      this.attemptGeo,
      isBest ? this.bestMat : this.attemptMat
    );

    // map attempt around a ring; map reaction to slight radius offset (visual data)
    const a = (idx * 0.55) % (Math.PI * 2);
    const baseR = this.attemptRadius;
    const offset =
      reactionMs == null ? 0.55 : clamp((reactionMs - 220) / 900, -0.15, 0.55);

    const r = baseR + offset;
    dot.position.set(
      Math.cos(a) * r,
      -0.9 + Math.sin(a * 0.35) * 0.35,
      Math.sin(a) * r
    );

    // subtle pop
    dot.scale.setScalar(0.1);
    dot.userData.pop = 1;

    this.attemptDots.add(dot);

    if (isBest) {
      this.spawnBestComet();
    }
  }

  resetAttempts() {
    while (this.attemptDots.children.length)
      this.attemptDots.remove(this.attemptDots.children[0]);
    this.attemptCount = 0;
  }

  /* ---------------- Comets (reward + ambience) ---------------- */
  createComets() {
    this.comets = [];
    this.cometGeo = new THREE.SphereGeometry(0.11, 16, 16);
    this.cometMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
  }

  spawnBestComet() {
    // One celebratory comet streak
    const comet = new THREE.Mesh(this.cometGeo, this.cometMat.clone());
    comet.position.set(-90, 18, -70);
    comet.userData.vx = 34 + Math.random() * 10;
    comet.userData.vy = -6 - Math.random() * 3;
    comet.userData.life = 0;
    this.scene.add(comet);
    this.comets.push(comet);
  }

  /* ---------------- Share card rendering ---------------- */
  async renderShareCard({ title, value, quality, best, avg, attempts }) {
    const w = 1000,
      h = 560;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");

    // background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#050b18");
    bg.addColorStop(0.5, "#07132b");
    bg.addColorStop(1, "#050b18");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // nebula glow
    const glow = ctx.createRadialGradient(
      w * 0.55,
      h * 0.45,
      10,
      w * 0.55,
      h * 0.45,
      420
    );
    glow.addColorStop(0, "rgba(96,165,250,0.38)");
    glow.addColorStop(0.4, "rgba(167,139,250,0.16)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // stars
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = Math.random() * 1.4;
      ctx.globalAlpha = 0.2 + Math.random() * 0.6;
      ctx.fillRect(x, y, r, r);
    }
    ctx.globalAlpha = 1;

    // card
    const x = 70,
      y = 92,
      cw = w - 140,
      ch = h - 170;
    roundRect(ctx, x, y, cw, ch, 28);
    ctx.fillStyle = "rgba(15,23,42,0.62)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148,163,184,0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // title
    ctx.fillStyle = "rgba(229,231,235,0.92)";
    ctx.font = "700 26px Inter, system-ui";
    ctx.fillText(title, x + 34, y + 54);

    // value (gradient)
    const grad = ctx.createLinearGradient(x + 34, y + 90, x + 400, y + 190);
    grad.addColorStop(0, "#22d3ee");
    grad.addColorStop(0.5, "#60a5fa");
    grad.addColorStop(1, "#a78bfa");

    ctx.font = "800 110px JetBrains Mono, monospace";
    ctx.fillStyle = grad;
    ctx.fillText(value, x + 34, y + 180);

    ctx.font = "700 16px Inter, system-ui";
    ctx.fillStyle = "rgba(229,231,235,0.75)";
    ctx.fillText(`Quality: ${quality}`, x + 38, y + 220);

    // stats
    ctx.font = "600 18px Inter, system-ui";
    ctx.fillStyle = "rgba(229,231,235,0.82)";
    ctx.fillText(`Attempts: ${attempts}`, x + 38, y + 270);
    ctx.fillText(`Best: ${best}`, x + 38, y + 305);
    ctx.fillText(`Average: ${avg}`, x + 38, y + 340);

    // footer
    ctx.font = "600 14px Inter, system-ui";
    ctx.fillStyle = "rgba(229,231,235,0.55)";
    ctx.fillText(
      "Made with a static 3D web app — timing uses performance.now()",
      x + 38,
      y + ch + 120
    );

    const url = c.toDataURL("image/png");
    return url;

    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  /* ---------------- main loop ---------------- */
  animate() {
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;

    // focus slows background motion
    const fdt = dt * this.focusFactor;

    // twinkle
    for (const tw of this.twinkle) {
      const wobble = 0.5 + 0.5 * Math.sin(t * tw.speed);
      tw.mat.opacity = tw.base * (1 - 0.06) + tw.base * (0.06 + wobble * 0.06);
    }

    // gentle galaxy drift
    this.starLayers.forEach((layer, i) => {
      layer.rotation.y += fdt * (0.00035 + i * 0.00022);
    });

    // nebula slow drift
    this.nebula.position.x = Math.sin(t * 0.02) * 1.2;
    this.nebula.position.y = 0.5 + Math.cos(t * 0.018) * 0.5;

    // background planets
    this.planets.forEach((p, i) => {
      p.rotation.y += fdt * (0.004 + i * 0.001);
    });

    // earth rotation
    this.earth.rotation.y += fdt * 0.055;
    this.clouds.rotation.y += fdt * 0.085;

    // parallax (gentle, stable)
    this.earth.rotation.x +=
      (this.mouse.y * 0.08 - this.earth.rotation.x) * 0.02;
    this.earth.rotation.y += this.mouse.x * 0.0016;

    // tint transitions
    this.tint.lerp(this.targetTint, dt * 1.6);
    this.earthMat.color.lerp(this.tint, dt * 1.15);

    // orbit speed depends on state + kick impulse
    const baseSpeed =
      this.state === VIS_STATE.READY
        ? 0.035
        : this.state === VIS_STATE.WAITING
        ? 0.014
        : this.state === VIS_STATE.ERROR
        ? 0.05
        : 0.018;

    // kick decays quickly
    const kick = this.kick;
    this.kick = Math.max(0, this.kick - dt * 2.8);

    this.orbitSpeed = baseSpeed + kick * 0.06;
    this.orbits.forEach((g) => (g.rotation.y += fdt * this.orbitSpeed));

    // atmosphere pulse synced with kick + time
    const pulse = 1 + Math.sin(t * 2) * 0.008 + kick * 0.03;
    this.atmosphere.scale.setScalar(pulse);
    this.atmoMat.opacity = 0.22 + kick * 0.12;

    // attempt dots pop animation
    this.attemptDots.children.forEach((m) => {
      if (m.userData.pop) {
        m.userData.pop = Math.max(0, m.userData.pop - dt * 2.4);
        const s = 1 - m.userData.pop;
        m.scale.setScalar(0.1 + s * 0.9);
      }
    });

    // attempt ring drift
    this.attemptDots.rotation.y += fdt * 0.007;

    // comets
    for (let i = this.comets.length - 1; i >= 0; i--) {
      const c = this.comets[i];
      c.userData.life += dt;
      c.position.x += dt * c.userData.vx;
      c.position.y += dt * c.userData.vy;
      c.material.opacity = clamp(1 - c.userData.life * 0.45, 0, 1);

      if (c.userData.life > 2.2) {
        this.scene.remove(c);
        this.comets.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this.animate());
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }
}
