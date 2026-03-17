import * as THREE from 'three';

import Stats from 'three/addons/libs/stats.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Octree } from 'three/addons/math/Octree.js';
import { Capsule } from 'three/addons/math/Capsule.js';

const clock = new THREE.Clock();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x88ccee);
scene.fog = new THREE.Fog(0x88ccee, 0, 120);

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
camera.rotation.order = 'YXZ';

// ===== LUCES =====
const fillLight1 = new THREE.HemisphereLight(0x4488bb, 0x002244, 0.6);
scene.add(fillLight1);

const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
directionalLight.position.set(-10, 30, 10);
directionalLight.castShadow = true;

directionalLight.shadow.camera.near = 0.01;
directionalLight.shadow.camera.far = 500;
directionalLight.shadow.camera.right = 80;
directionalLight.shadow.camera.left = -80;
directionalLight.shadow.camera.top = 80;
directionalLight.shadow.camera.bottom = -80;
directionalLight.shadow.mapSize.width = 2048;
directionalLight.shadow.mapSize.height = 2048;

scene.add(directionalLight);

// ===== RENDER =====
const container = document.body;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
container.appendChild(renderer.domElement);

// ===== STATS =====
const stats = new Stats();
stats.dom.style.position = 'absolute';
stats.dom.style.top = '0px';
container.appendChild(stats.dom);

// ===== CONSTANTES =====
const GRAVITY = 25;
const STEPS_PER_FRAME = 5;

// ===== MUNDO Y JUGADOR =====
const worldOctree = new Octree();

const playerCollider = new Capsule(
  new THREE.Vector3(0, 0.35, 0),
  new THREE.Vector3(0, 1.0, 0),
  0.35
);

const playerVelocity = new THREE.Vector3();
const playerDirection = new THREE.Vector3();

let playerOnFloor = false;
let mouseTime = 0;

const keyStates = {};

// ===== BOLAS =====
const NUM_SPHERES = 100;
const SPHERE_RADIUS = 0.2;
const spheres = [];

const sphereGeometry = new THREE.IcosahedronGeometry(SPHERE_RADIUS, 5);
const sphereMaterial = new THREE.MeshLambertMaterial({ color: 0x00ff00 });

let sphereIdx = 0;

for (let i = 0; i < NUM_SPHERES; i++) {
  const sphere = new THREE.Mesh(sphereGeometry, sphereMaterial);
  sphere.castShadow = true;
  sphere.receiveShadow = true;
  scene.add(sphere);

  spheres.push({
    mesh: sphere,
    collider: new THREE.Sphere(new THREE.Vector3(0, -100, 0), SPHERE_RADIUS),
    velocity: new THREE.Vector3()
  });
}

// ===== INPUT =====
document.addEventListener('keydown', (event) => {
  keyStates[event.code] = true;
});

document.addEventListener('keyup', (event) => {
  keyStates[event.code] = false;
});

container.addEventListener('mousedown', () => {
  if (document.pointerLockElement !== document.body) {
    document.body.requestPointerLock();
    mouseTime = performance.now();
  } else {
    throwBall();
  }
});

document.body.addEventListener('mousemove', (event) => {
  if (document.pointerLockElement === document.body) {
    camera.rotation.y -= event.movementX / 500;
    camera.rotation.x -= event.movementY / 500;

    camera.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, camera.rotation.x));
  }
});

// ===== CARGA DEL ESCENARIO GLTF =====
const loader = new GLTFLoader();

loader.load(
  './models/desert-arena/scene.gltf',
  (gltf) => {
    const world = gltf.scene;

    world.scale.set(1, 1, 1);
    world.position.set(0, 0, 0);
    world.rotation.set(0, 0, 0);

    world.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;

        if (child.material) {
          child.material.side = THREE.FrontSide;
        }
      }
    });

    scene.add(world);
    worldOctree.fromGraphNode(world);

    console.log('Escenario cargado correctamente');
  },
  undefined,
  (error) => {
    console.error('Error al cargar el escenario GLTF:', error);
  }
);

// ===== FÍSICA DEL JUGADOR =====
function playerCollisions() {
  const result = worldOctree.capsuleIntersect(playerCollider);

  playerOnFloor = false;

  if (result) {
    playerOnFloor = result.normal.y > 0;

    if (!playerOnFloor) {
      playerVelocity.addScaledVector(
        result.normal,
        -result.normal.dot(playerVelocity)
      );
    }

    playerCollider.translate(result.normal.multiplyScalar(result.depth));
  }
}

function updatePlayer(deltaTime) {
  let damping = Math.exp(-4 * deltaTime) - 1;

  if (!playerOnFloor) {
    playerVelocity.y -= GRAVITY * deltaTime;
    damping *= 0.1;
  }

  playerVelocity.addScaledVector(playerVelocity, damping);

  const deltaPosition = playerVelocity.clone().multiplyScalar(deltaTime);
  playerCollider.translate(deltaPosition);

  playerCollisions();

  camera.position.copy(playerCollider.end);
}

function controls(deltaTime) {
  const speed = playerOnFloor ? 25 : 8;

  if (keyStates['KeyW']) {
    playerVelocity.add(getForwardVector().multiplyScalar(speed * deltaTime));
  }

  if (keyStates['KeyS']) {
    playerVelocity.add(getForwardVector().multiplyScalar(-speed * deltaTime));
  }

  if (keyStates['KeyA']) {
    playerVelocity.add(getSideVector().multiplyScalar(-speed * deltaTime));
  }

  if (keyStates['KeyD']) {
    playerVelocity.add(getSideVector().multiplyScalar(speed * deltaTime));
  }

  if (playerOnFloor && keyStates['Space']) {
    playerVelocity.y = 15;
  }
}

function getForwardVector() {
  camera.getWorldDirection(playerDirection);
  playerDirection.y = 0;
  playerDirection.normalize();
  return playerDirection;
}

function getSideVector() {
  camera.getWorldDirection(playerDirection);
  playerDirection.y = 0;
  playerDirection.normalize();
  playerDirection.cross(camera.up);
  return playerDirection;
}

// ===== BOLAS =====
function throwBall() {
  const sphere = spheres[sphereIdx];

  camera.getWorldDirection(playerDirection);

  sphere.collider.center
    .copy(playerCollider.end)
    .addScaledVector(playerDirection, 1.5);

  const impulse = 12;

  sphere.velocity.copy(playerDirection).multiplyScalar(impulse);
  sphere.velocity.addScaledVector(playerVelocity, 2);

  sphereIdx = (sphereIdx + 1) % spheres.length;
}

function spheresCollisions() {
  for (let i = 0, length = spheres.length; i < length; i++) {
    const s1 = spheres[i];

    for (let j = i + 1; j < length; j++) {
      const s2 = spheres[j];

      const d2 = s1.collider.center.distanceToSquared(s2.collider.center);
      const r = s1.collider.radius + s2.collider.radius;
      const r2 = r * r;

      if (d2 < r2) {
        const normal = new THREE.Vector3()
          .subVectors(s1.collider.center, s2.collider.center)
          .normalize();

        const v1 = normal.clone().multiplyScalar(normal.dot(s1.velocity));
        const v2 = normal.clone().multiplyScalar(normal.dot(s2.velocity));

        s1.velocity.add(v2).sub(v1);
        s2.velocity.add(v1).sub(v2);

        const distance = Math.sqrt(d2) || 0.0001;
        const correction = (r - distance) / 2;

        s1.collider.center.addScaledVector(normal, correction);
        s2.collider.center.addScaledVector(normal, -correction);
      }
    }
  }
}

function updateSpheres(deltaTime) {
  for (const sphere of spheres) {
    sphere.collider.center.addScaledVector(sphere.velocity, deltaTime);

    const result = worldOctree.sphereIntersect(sphere.collider);

    if (result) {
      sphere.collider.center.add(result.normal.clone().multiplyScalar(result.depth));

      const velocityAlongNormal = result.normal.dot(sphere.velocity);
      if (velocityAlongNormal < 0) {
        sphere.velocity.addScaledVector(result.normal, -1.5 * velocityAlongNormal);
      }
    } else {
      sphere.velocity.y -= GRAVITY * deltaTime;
    }

    const damping = Math.exp(-1.5 * deltaTime) - 1;
    sphere.velocity.addScaledVector(sphere.velocity, damping);

    sphere.mesh.position.copy(sphere.collider.center);
  }

  spheresCollisions();
}

// ===== ANIMACIÓN =====
function animate() {
  const deltaTime = Math.min(0.05, clock.getDelta());

  for (let i = 0; i < STEPS_PER_FRAME; i++) {
    const stepTime = deltaTime / STEPS_PER_FRAME;

    controls(stepTime);
    updatePlayer(stepTime);
    updateSpheres(stepTime);
  }

  renderer.render(scene, camera);
  stats.update();

  requestAnimationFrame(animate);
}

animate();

// ===== RESIZE =====
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});