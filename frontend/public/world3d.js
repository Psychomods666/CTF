import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

(() => {
  const canvas = document.getElementById("world3d");
  const panel = document.getElementById("worldPanel");
  const telemetry = document.getElementById("worldTelemetry");
  if (!canvas || !panel) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let renderer, scene, camera, core, raf = 0, active = false;
  const clock = new THREE.Clock();

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: window.innerWidth > 700,
      powerPreference: "low-power"
    });
  } catch (error) {
    canvas.hidden = true;
    if (telemetry) telemetry.textContent = "3D RENDERER UNAVAILABLE";
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 1.1, 10);

  const ambient = new THREE.AmbientLight(0x8cae83, 1.15);
  scene.add(ambient);
  const limeLight = new THREE.PointLight(0xb7ff00, 22, 18);
  limeLight.position.set(-3, 3, 4);
  scene.add(limeLight);
  const violetLight = new THREE.PointLight(0x5b18ff, 18, 18);
  violetLight.position.set(3, -2, -3);
  scene.add(violetLight);

  const world = new THREE.Group();
  scene.add(world);
  core = new THREE.Group();
  world.add(core);

  const coreMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.42, 2),
    new THREE.MeshStandardMaterial({
      color: 0x101a10,
      metalness: 0.82,
      roughness: 0.28,
      wireframe: true,
      emissive: 0x15220b,
      emissiveIntensity: 0.8
    })
  );
  core.add(coreMesh);

  const inner = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.88, 1),
    new THREE.MeshStandardMaterial({
      color: 0x5b18ff,
      emissive: 0x321080,
      emissiveIntensity: 0.5,
      metalness: 0.7,
      roughness: 0.35,
      transparent: true,
      opacity: 0.42,
      wireframe: true
    })
  );
  core.add(inner);

  [2.15, 2.55, 3.0].forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.008 + index * 0.002, 6, 140),
      new THREE.MeshBasicMaterial({
        color: index === 1 ? 0x5b18ff : 0xb7ff00,
        transparent: true,
        opacity: 0.48 - index * 0.08
      })
    );
    ring.rotation.x = Math.PI * (0.28 + index * 0.12);
    ring.rotation.y = index * 0.7;
    core.add(ring);
  });

  const positions = [
    [-3.5, 1.1, 0.3], [-1.4, 2.8, -0.4], [1.8, 2.1, 0.2],
    [3.6, -0.8, -0.3], [0.2, -2.8, 0.5], [-2.7, -1.7, -0.6]
  ];
  const nodeMaterial = new THREE.MeshStandardMaterial({
    color: 0xb7ff00,
    emissive: 0x527700,
    emissiveIntensity: 1.4,
    metalness: 0.4,
    roughness: 0.25
  });
  const nodes = [];
  positions.forEach((point, index) => {
    const node = new THREE.Mesh(
      new THREE.OctahedronGeometry(index % 2 ? 0.12 : 0.17, 0),
      index === 2 || index === 4
        ? new THREE.MeshStandardMaterial({color:0x8d6bff,emissive:0x5b18ff,emissiveIntensity:1.2})
        : nodeMaterial
    );
    node.position.set(...point);
    world.add(node);
    nodes.push(node);
  });

  const linePositions = [];
  positions.forEach((point) => {
    linePositions.push(0, 0, 0, ...point);
  });
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
  const lines = new THREE.LineSegments(
    lineGeometry,
    new THREE.LineBasicMaterial({color:0x8da77c,transparent:true,opacity:0.3})
  );
  world.add(lines);

  const starCount = window.innerWidth < 600 ? 240 : 520;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = (Math.random() - 0.5) * 17;
    starPositions[i * 3 + 1] = (Math.random() - 0.5) * 9;
    starPositions[i * 3 + 2] = (Math.random() - 0.5) * 8 - 2;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({color:0xb7ff00,size:0.018,transparent:true,opacity:0.55})
  );
  scene.add(stars);

  function resize() {
    const width = Math.max(1, panel.clientWidth);
    const height = Math.max(1, panel.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = width < 600 ? 12.5 : 10;
    camera.updateProjectionMatrix();
    render();
  }

  function render() {
    renderer.render(scene, camera);
  }

  function animate() {
    if (!active) return;
    raf = requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime();
    const speed = Number(getComputedStyle(document.documentElement).getPropertyValue("--world-camera-speed")) || 1;
    const intensity = Number(getComputedStyle(document.documentElement).getPropertyValue("--motion-intensity")) || 0.75;
    world.rotation.y = elapsed * 0.055 * speed * intensity;
    world.rotation.x = Math.sin(elapsed * 0.16) * 0.055 * intensity;
    core.rotation.y = -elapsed * 0.09 * speed * intensity;
    core.rotation.x = Math.sin(elapsed * 0.21) * 0.08 * intensity;
    nodes.forEach((node, index) => {
      node.position.y = positions[index][1] + Math.sin(elapsed * 0.65 + index) * 0.1 * intensity;
    });
    stars.rotation.y = elapsed * 0.003 * intensity;
    render();
  }

  function start() {
    if (reduced || document.body.classList.contains("motion-off") || document.hidden || active) {
      render();
      return;
    }
    active = true;
    clock.start();
    animate();
  }

  function stop() {
    active = false;
    cancelAnimationFrame(raf);
    render();
  }

  new ResizeObserver(resize).observe(panel);
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
  new MutationObserver(() => {
    if (document.body.classList.contains("motion-off")) stop();
    else start();
  }).observe(document.body, {attributes:true, attributeFilter:["class"]});
  window.addEventListener("pagehide", stop);
  resize();
  start();

  async function syncTelemetry() {
    try {
      const base = window.PSYCHOMODS_API_BASE || "";
      const response = await fetch(base + "/api/world/telemetry", {credentials:"omit"});
      if (!response.ok) throw new Error("telemetry unavailable");
      const data = await response.json();
      if (telemetry) telemetry.textContent =
        "24H / " + data.captures + " CAPTURES · " +
        data.active_operators + " ACTIVE OPERATORS · " +
        data.published_missions + " MISSIONS";
    } catch {
      if (telemetry) telemetry.textContent = "WORLD ENGINE / STANDBY";
    }
  }
  syncTelemetry();
  window.setInterval(syncTelemetry, 60000);
})();
