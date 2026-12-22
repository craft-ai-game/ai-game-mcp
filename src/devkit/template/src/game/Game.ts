import * as THREE from "three";

export interface GameHandle {
  dispose(): void;
}

/**
 * 一个最小可运行的 three.js 场景：发光的小宠物在圆形浮岛上，
 * 方向键 / WASD 移动，靠近星星就会把它「吃掉」并刷新下一颗。
 * 拿到 dev kit 后直接把这里替换成你的玩法即可。
 */
export function startGame(canvas: HTMLCanvasElement | null): GameHandle {
  const renderer = new THREE.WebGLRenderer({
    canvas: canvas ?? undefined,
    antialias: true,
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0a0d);
  scene.fog = new THREE.Fog(0x0a0a0d, 14, 34);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  camera.position.set(0, 8.5, 10);
  camera.lookAt(0, 0, 0);

  // ---- 灯光 ----
  scene.add(new THREE.HemisphereLight(0x8fd3ff, 0x1a1a2e, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(6, 12, 5);
  scene.add(sun);

  // ---- 浮岛 ----
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(6, 4.2, 1.2, 48, 1),
    new THREE.MeshStandardMaterial({ color: 0x2b3a67, roughness: 0.85, metalness: 0.1 }),
  );
  island.position.y = -0.6;
  scene.add(island);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(6, 0.08, 12, 64),
    new THREE.MeshBasicMaterial({ color: 0x66ccff }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.02;
  scene.add(rim);

  // ---- 玩家：一只会呼吸的发光小宠物 ----
  const player = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 32, 24),
    new THREE.MeshStandardMaterial({
      color: 0xffb3d9,
      roughness: 0.35,
      emissive: 0xff5c9e,
      emissiveIntensity: 0.35,
    }),
  );
  body.position.y = 0.65;
  player.add(body);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a2e });
  for (const sx of [-0.2, 0.2]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), eyeMat);
    eye.position.set(sx, 0.78, 0.48);
    player.add(eye);
  }
  player.position.set(0, 0, 0);
  scene.add(player);

  // ---- 星星 ----
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffe08a,
    emissive: 0xffb020,
    emissiveIntensity: 0.9,
    roughness: 0.3,
  });
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), starMat);
  star.position.set(2.6, 1.0, -1.8);
  scene.add(star);

  // ---- 输入 ----
  const keys = new Set<string>();
  const onKeyDown = (event: KeyboardEvent) => {
    keys.add(event.key.toLowerCase());
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(event.key.toLowerCase())) {
      event.preventDefault();
    }
  };
  const onKeyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase());
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  // ---- 尺寸自适应：canvas 由宿主撑满，渲染器要跟着窗口走 ----
  const resize = () => {
    const host = canvas ?? document.body;
    const width = Math.max(1, host.clientWidth || window.innerWidth);
    const height = Math.max(1, host.clientHeight || window.innerHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  // ---- 主循环 ----
  const velocity = new THREE.Vector2();
  const clock = new THREE.Clock();
  let raf = 0;
  let score = 0;

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    const time = clock.elapsedTime;

    const dir = new THREE.Vector2(
      (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0),
      (keys.has("s") || keys.has("arrowdown") ? 1 : 0) - (keys.has("w") || keys.has("arrowup") ? 1 : 0),
    );
    if (dir.lengthSq() > 0) dir.normalize();
    velocity.addScaledVector(dir, 38 * dt);
    velocity.multiplyScalar(Math.max(0, 1 - 8 * dt));

    player.position.addScaledVector(velocity, dt);
    // 限制在浮岛半径内
    const dist = Math.hypot(player.position.x, player.position.z);
    const maxRadius = 5.2;
    if (dist > maxRadius) {
      player.position.x *= maxRadius / dist;
      player.position.z *= maxRadius / dist;
    }

    // 朝向移动方向 + 轻微呼吸
    if (velocity.lengthSq() > 0.01) {
      player.rotation.y = Math.atan2(velocity.x, velocity.y);
    }
    body.scale.setScalar(1 + Math.sin(time * 3) * 0.04);

    star.rotation.y += dt * 2.2;
    star.position.y = 1.0 + Math.sin(time * 2) * 0.18;

    const dx = star.position.x - player.position.x;
    const dz = star.position.z - player.position.z;
    if (Math.hypot(dx, dz) < 0.9) {
      score += 1;
      const angle = Math.random() * Math.PI * 2;
      const radius = 1.8 + Math.random() * 3.2;
      star.position.set(Math.cos(angle) * radius, 1.0, Math.sin(angle) * radius);
    }

    renderer.render(scene, camera);
  };
  frame();

  return {
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", resize);
      renderer.dispose();
    },
  };
}
