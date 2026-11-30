import * as THREE from "three";
import type { TreeState, ThreeCore } from "../types";
import {
    buildParticleTree,
    type ParticleRecord,
    type ParticleTreeData,
} from "../particles/buildParticleTree";

/**
 * 粒子圣诞树渲染系统
 *
 * 用 GPU Points + 自定义着色器替换原先「1500 个独立 Mesh」的树体。
 * 着色器算法移植自 simmszh/christmas_tree 的 scene.js，
 * 并扩展了 Tree/Scatter 两种形态之间的顶点插值，以承接原有手势逻辑。
 */

/** simmszh 坐标系（y: 0~10.14）→ 本工程坐标系（y: -12~+12）的统一变换 */
const Y_CENTER_SRC = 5.13 * 2.35; // 源坐标缩放后的中心高度
const Y_SHIFT = -Y_CENTER_SRC;

/** 把源坐标数组转换到本工程尺度与原点位置 */
function transformPositions(src: Float32Array): Float32Array {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
        out[i] = src[i]! * 2.35;
        out[i + 1] = src[i + 1]! * 2.35 + Y_SHIFT;
        out[i + 2] = src[i + 2]! * 2.35;
    }
    return out;
}

/** 计算每颗粒子在散开形态下的目标位置（确定性随机球面） */
function buildScatterTargets(
    position: Float32Array,
    seedBase: number
): Float32Array {
    const count = position.length / 3;
    const out = new Float32Array(position.length);
    let s = seedBase >>> 0;
    const rnd = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
        const r = 20 + rnd() * 26;
        const theta = rnd() * Math.PI * 2;
        const phi = Math.acos(2 * rnd() - 1);
        out[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        out[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.75;
        out[i * 3 + 2] = r * Math.cos(phi);
    }
    return out;
}

const TREE_VERT = `
precision highp float;
uniform float uTime;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uReveal;
uniform float uProgress;
uniform vec3 uLow;
uniform vec3 uMid;
uniform vec3 uHigh;
uniform vec3 uAccent;
attribute vec3 aScatter;
attribute float aSize;
attribute float aPhase;
attribute float aMix;
attribute float aAccent;
attribute float aSpark;
varying vec3 vColor;
varying float vBright;
varying float vFlare;
varying float vAlpha;

void main() {
  // 按高度从下往上逐渐点亮，形成生长感
  float hNorm = clamp((position.y + 12.0) / 24.0, 0.0, 1.0);
  float grow = smoothstep(hNorm - 0.22, hNorm + 0.10, uReveal);
  if (grow <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    vBright = 0.0;
    vFlare = 0.0;
    return;
  }

  vec3 p = mix(position, aScatter, uProgress);

  float heightFactor = 0.35 + max(0.0, position.y + 12.0) * 0.028;
  p.x += sin(uTime * 0.52 + aPhase * 6.28318 + position.y * 0.16) * 0.070 * heightFactor;
  p.z += cos(uTime * 0.44 + aPhase * 5.37 + position.y * 0.12) * 0.062 * heightFactor;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float twinkle = 0.72 + 0.28 * sin(uTime * 2.15 + aPhase * 6.28318 * 2.0);
  float dist = max(0.1, -mv.z);
  gl_PointSize = aSize * uPixelRatio * 1.32 * (uSizeScale / dist) * (0.82 + 0.36 * twinkle);
  gl_Position = projectionMatrix * mv;

  vec3 color = mix(uLow, uMid, smoothstep(0.0, 0.58, aMix));
  color = mix(color, uHigh, smoothstep(0.42, 1.0, aMix));
  color = mix(color, uAccent, aAccent);
  color = mix(color, vec3(1.0, 0.985, 0.945), aSpark * 0.9);

  vColor = color;
  vBright = twinkle;
  vFlare = aAccent * 0.85;
  vAlpha = grow;
}
`;

const TREE_FRAG = `
precision highp float;
varying vec3 vColor;
varying float vBright;
varying float vFlare;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.001) discard;
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float core = pow(max(0.0, 1.0 - d), 2.7);
  float halo = pow(max(0.0, 1.0 - d), 1.15) * 0.30;
  float flare = 0.0;
  if (vFlare > 0.01) {
    float rx = (1.0 - smoothstep(0.0, 0.055, abs(p.x))) * (1.0 - smoothstep(0.0, 0.5, abs(p.y)));
    float ry = (1.0 - smoothstep(0.0, 0.055, abs(p.y))) * (1.0 - smoothstep(0.0, 0.5, abs(p.x)));
    flare = (rx + ry) * vFlare;
  }
  float alpha = (core + halo * 0.75 + flare * 0.72) * vBright * vAlpha;
  vec3 color = vColor * (0.44 + 1.34 * core + 0.9 * flare);
  gl_FragColor = vec4(color, alpha);
}
`;

const ORNAMENT_VERT = `
precision highp float;
uniform float uTime;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uReveal;
uniform float uProgress;
attribute vec3 aScatter;
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float hNorm = clamp((position.y + 12.0) / 24.0, 0.0, 1.0);
  float grow = smoothstep(hNorm - 0.25, hNorm + 0.12, uReveal);
  if (grow <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    return;
  }

  vec3 p = mix(position, aScatter, uProgress);
  p.x += sin(uTime * 0.52 + aPhase * 6.28318 + position.y * 0.16) * 0.055;
  p.z += cos(uTime * 0.44 + aPhase * 5.37) * 0.048;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float twinkle = 0.78 + 0.22 * sin(uTime * 1.8 + aPhase * 12.56);
  gl_PointSize = aSize * uPixelRatio * (uSizeScale * 0.86 / max(0.1, -mv.z)) * (0.9 + 0.16 * twinkle);
  gl_Position = projectionMatrix * mv;

  vColor = aColor;
  vAlpha = twinkle * grow;
}
`;

const ORNAMENT_FRAG = `
precision highp float;
varying vec3 vColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.001) discard;
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float core = pow(max(0.0, 1.0 - d), 3.6);
  float halo = pow(max(0.0, 1.0 - d), 1.25) * 0.16;
  float rx = (1.0 - smoothstep(0.0, 0.035, abs(p.x))) * (1.0 - smoothstep(0.0, 0.5, abs(p.y)));
  float ry = (1.0 - smoothstep(0.0, 0.035, abs(p.y))) * (1.0 - smoothstep(0.0, 0.5, abs(p.x)));
  float flare = (rx + ry) * 0.42;
  float alpha = (core + halo + flare) * vAlpha;
  vec3 color = vColor * (0.8 + 1.7 * core) + vec3(1.0, 0.96, 0.86) * flare * 0.8;
  gl_FragColor = vec4(color, alpha);
}
`;

export class ParticleTreeSystem {
    private readonly core: ThreeCore;
    private readonly clock: THREE.Clock;
    private readonly group: THREE.Group;
    private data: ParticleTreeData | null;
    private materials: THREE.ShaderMaterial[];
    private points: THREE.Points[];
    private progress: number;
    private reveal: number;
    private disposed: boolean;
    readonly count: number;

    constructor(core: ThreeCore, clock: THREE.Clock, seed = 20261224) {
        this.core = core;
        this.clock = clock;
        this.group = new THREE.Group();
        this.data = buildParticleTree(seed);
        this.materials = [];
        this.points = [];
        this.progress = 0;
        this.reveal = 0;
        this.disposed = false;
        this.count = this.data.total;
        this.core.mainGroup.add(this.group);
    }

    /** 构建全部粒子对象（树体、灯带、挂饰、地面光尘） */
    build() {
        const d = this.data;
        if (!d) return;

        const accent = new THREE.Color(0xffd966);
        const base = new THREE.Color(0x03180a);

        const treeUniforms = {
            uTime: { value: 0 },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
            uSizeScale: { value: 90.0 },
            uReveal: { value: 0 },
            uProgress: { value: 0 },
            uLow: { value: base.clone() },
            uMid: { value: new THREE.Color(0x11803c) },
            uHigh: { value: new THREE.Color(0x9cf7b8) },
            uAccent: { value: accent.clone() },
        };

        const treeMat = new THREE.ShaderMaterial({
            uniforms: treeUniforms,
            vertexShader: TREE_VERT,
            fragmentShader: TREE_FRAG,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: THREE.AdditiveBlending,
        });

        this.materials.push(treeMat);

        this.addPointCloud(d.tree, treeMat, 1, 0x1);
        this.addPointCloud(d.garland, treeMat, 2, 0x2);

        const ornUniforms = {
            uTime: { value: 0 },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
            uSizeScale: { value: 90.0 },
            uReveal: { value: 0 },
            uProgress: { value: 0 },
        };

        const ornMat = new THREE.ShaderMaterial({
            uniforms: ornUniforms,
            vertexShader: ORNAMENT_VERT,
            fragmentShader: ORNAMENT_FRAG,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: THREE.AdditiveBlending,
        });

        this.materials.push(ornMat);

        this.addOrnamentCloud(d.ornaments, ornMat, 3, 0x3);
        this.addOrnamentCloud(d.ground, ornMat, 4, 0x4);
    }

    private addPointCloud(
        rec: ParticleRecord,
        material: THREE.ShaderMaterial,
        renderOrder: number,
        seed: number
    ) {
        const positions = transformPositions(rec.position);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute(
            "aScatter",
            new THREE.BufferAttribute(buildScatterTargets(positions, seed * 7919), 3)
        );
        geometry.setAttribute("aSize", new THREE.BufferAttribute(rec.size, 1));
        geometry.setAttribute("aPhase", new THREE.BufferAttribute(rec.phase, 1));
        geometry.setAttribute("aMix", new THREE.BufferAttribute(rec.mix, 1));
        geometry.setAttribute("aAccent", new THREE.BufferAttribute(rec.accent, 1));
        geometry.setAttribute("aSpark", new THREE.BufferAttribute(rec.spark, 1));
        geometry.computeBoundingSphere();

        const pts = new THREE.Points(geometry, material);
        pts.renderOrder = renderOrder;
        // 形变时顶点会飞出包围球，禁用视锥剔除避免整体消失
        pts.frustumCulled = false;
        this.group.add(pts);
        this.points.push(pts);
    }

    private addOrnamentCloud(
        rec: { position: Float32Array; color: Float32Array; size: Float32Array; phase: Float32Array },
        material: THREE.ShaderMaterial,
        renderOrder: number,
        seed: number
    ) {
        const positions = transformPositions(rec.position);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute(
            "aScatter",
            new THREE.BufferAttribute(buildScatterTargets(positions, seed * 104729), 3)
        );
        geometry.setAttribute("aColor", new THREE.BufferAttribute(rec.color, 3));
        geometry.setAttribute("aSize", new THREE.BufferAttribute(rec.size, 1));
        geometry.setAttribute("aPhase", new THREE.BufferAttribute(rec.phase, 1));
        geometry.computeBoundingSphere();

        const pts = new THREE.Points(geometry, material);
        pts.renderOrder = renderOrder;
        pts.frustumCulled = false;
        this.group.add(pts);
        this.points.push(pts);
    }

    /** 顶部星标在世界坐标中的高度 */
    get starY(): number {
        return (this.data?.starY ?? 10.6) * 2.35 + Y_SHIFT;
    }

    /**
     * 每帧更新。
     * - TREE：粒子聚成树形
     * - SCATTER / FOCUS：粒子向外散开（手势可控旋转由 TreeExperience 负责）
     */
    update(state: TreeState, dt: number) {
        if (this.disposed) return;

        const t = this.clock.elapsedTime;

        // 入场生长动画
        if (this.reveal < 1) {
            this.reveal = Math.min(1, this.reveal + dt * 0.55);
        }

        // 目标形态：树形 0，散开 1
        const targetProgress =
            state.mode === "TREE" ? 0 : state.mode === "SCATTER" || state.mode === "FOCUS" ? 1 : 0;

        const speed = targetProgress > this.progress ? 2.6 : 3.4;
        this.progress += (targetProgress - this.progress) * Math.min(1, speed * dt);

        for (const mat of this.materials) {
            const u = mat.uniforms;
            if (!u) continue;
            if (u.uTime) u.uTime.value = t;
            if (u.uProgress) u.uProgress.value = this.progress;
            if (u.uReveal) u.uReveal.value = this.reveal;
        }
    }

    /** 窗口尺寸变化时更新像素比 */
    resize() {
        const pr = Math.min(window.devicePixelRatio, 2);
        for (const mat of this.materials) {
            if (mat.uniforms?.uPixelRatio) mat.uniforms.uPixelRatio.value = pr;
        }
    }

    dispose() {
        this.disposed = true;
        for (const pts of this.points) {
            pts.geometry.dispose();
        }
        for (const mat of this.materials) {
            mat.dispose();
        }
        this.points = [];
        this.materials = [];
        this.group.clear();
        this.core.mainGroup.remove(this.group);
        this.data = null;
    }
}
