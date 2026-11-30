/**
 * 粒子树数据生成器
 *
 * 移植自 simmszh/christmas_tree 的 christmas_tree.py（Python），
 * 保持原有的程序化几何算法与随机分布，改用 TypeScript 实现，
 * 以便在构建期/运行时直接生成，无需外挂 JSON。
 *
 * 原项目坐标尺度：高约 10.14，半径约 4.14
 * 本工程（fundbay）尺度：treeHeight=24 / treeRadius=8
 * 因此生成后统一乘以 SCALE 放大到本工程尺寸。
 */

/** 目标坐标系下的缩放倍率：simmszh 树高 10.14 → fundbay 24 */
export const PARTICLE_SCALE = 2.35;

const BASE_Y = 0.32;
const TREE_H = 9.66;
const BASE_RADIUS = 4.0;
const GOLDEN_ANGLE = Math.PI * (3.0 - Math.sqrt(5.0));

/** mulberry32：确定性的 32 位随机数发生器，保证每次生成结果一致 */
function createRng(seed: number) {
    let a = seed >>> 0;
    return function next(): number {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function gauss(rng: () => number, sigma: number): number {
    // Box-Muller，等价于 Python 的 random.gauss(0, sigma)
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * sigma;
}

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

/** 树体轮廓半径：u=0 为底部，u=1 为树尖 */
function radiusAt(u: number): number {
    return BASE_RADIUS * Math.pow(1.0 - u, 1.08) + 0.075;
}

/** 数值取整到 3 位，减小数据体积 */
function r3(v: number): number {
    return Math.round(v * 1000) / 1000;
}

export interface ParticleRecord {
    position: Float32Array;
    mix: Float32Array;
    accent: Float32Array;
    spark: Float32Array;
    size: Float32Array;
    phase: Float32Array;
    count: number;
}

export interface OrnamentRecord {
    position: Float32Array;
    color: Float32Array;
    size: Float32Array;
    phase: Float32Array;
    count: number;
}

class Builder {
    pos: number[] = [];
    mix: number[] = [];
    accent: number[] = [];
    spark: number[] = [];
    size: number[] = [];
    phase: number[] = [];

    get count(): number {
        return this.size.length;
    }

    add(
        x: number,
        y: number,
        z: number,
        mix: number,
        accent: boolean,
        spark: boolean,
        size: number,
        phase: number
    ) {
        this.pos.push(r3(x), r3(y), r3(z));
        this.mix.push(r3(clamp01(mix)));
        this.accent.push(accent ? 1 : 0);
        this.spark.push(spark ? 1 : 0);
        this.size.push(r3(size));
        this.phase.push(r3(((phase % 1) + 1) % 1));
    }

    toRecord(): ParticleRecord {
        return {
            position: new Float32Array(this.pos),
            mix: new Float32Array(this.mix),
            accent: new Float32Array(this.accent),
            spark: new Float32Array(this.spark),
            size: new Float32Array(this.size),
            phase: new Float32Array(this.phase),
            count: this.count,
        };
    }
}

/** 分层下垂枝条 + 体积状针叶云 */
function buildFoliage(rng: () => number, target: number): Builder {
    const tree = new Builder();
    const tiers = 19;

    for (let tier = 0; tier < tiers; tier++) {
        const u = tier / (tiers - 1);
        const y = BASE_Y + u * TREE_H;
        const tierRadius = radiusAt(u);
        const branchCount = Math.max(5, Math.round(15 - 7 * u));

        for (let branch = 0; branch < branchCount; branch++) {
            const baseAngle =
                tier * GOLDEN_ANGLE +
                branch * (Math.PI * 2 / branchCount) +
                (rng() * 2 - 1) * 0.17;
            const length = tierRadius * (0.68 + rng() * 0.365) + 0.07;
            const droop =
                (0.1 + (0.42 * length) / BASE_RADIUS) * (0.82 + rng() * 0.36);
            const branchPoints = Math.floor(16 + 24 * (1.0 - u));

            for (let j = 0; j < branchPoints; j++) {
                const s = (j + rng()) / branchPoints;
                const radius = 0.1 + s * length;
                const angle =
                    baseAngle +
                    Math.sin(s * 4.2 + branch) * 0.032 +
                    gauss(rng, 0.032);
                const x = Math.cos(angle) * radius + gauss(rng, 0.045);
                const z = Math.sin(angle) * radius + gauss(rng, 0.045);
                const yy = Math.max(
                    0.06,
                    y -
                        droop * Math.pow(s, 1.7) +
                        Math.sin(s * Math.PI) * 0.035 +
                        gauss(rng, 0.045)
                );
                const mix =
                    0.05 + 0.7 * u + 0.3 * s + gauss(rng, 0.065);
                const accent = rng() < 0.0055;
                const spark = !accent && rng() < 0.016;
                const size =
                    (1.05 + rng() * 1.2) * (1.0 + 0.2 * s) * (1.0 - 0.2 * u);
                tree.add(x, yy, z, mix, accent, spark, size, rng());
            }
        }
    }

    // 针叶云：填充锥体，偏向被照亮的壳层
    while (tree.count < target) {
        const u = Math.pow(rng(), 0.74);
        const y = BASE_Y + u * TREE_H;
        const rim = radiusAt(u);
        const radial = rim * (0.2 + 0.83 * Math.sqrt(rng()));
        const angle = rng() * Math.PI * 2;
        const x = Math.cos(angle) * radial + gauss(rng, 0.035);
        const z = Math.sin(angle) * radial + gauss(rng, 0.035);
        const yy = y + gauss(rng, 0.075);
        const mix = 0.08 + 0.67 * u + 0.27 * rng() + gauss(rng, 0.045);
        const accent = rng() < 0.0035;
        const spark = !accent && rng() < 0.013;
        const size = (0.95 + rng() * 1.05) * (1.0 - 0.18 * u);
        tree.add(x, yy, z, mix, accent, spark, size, rng());
    }

    // 树尖处的几根亮针
    for (let i = 0; i < 70; i++) {
        const a = rng() * Math.PI * 2;
        const r = rng() * 0.16;
        tree.add(
            Math.cos(a) * r,
            BASE_Y + TREE_H + (-0.04 + rng() * 0.26),
            Math.sin(a) * r,
            0.88 + rng() * 0.12,
            false,
            true,
            1.5 + rng() * 1.3,
            rng()
        );
    }
    return tree;
}

/** 缠绕树体的暖色螺旋灯带 */
function buildGarland(rng: () => number, count = 1550): Builder {
    const g = new Builder();
    const turns = 6.25;
    for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        const y = BASE_Y + 0.1 + u * (TREE_H - 0.24);
        const angle = u * Math.PI * 2 * turns + 0.45;
        const rim = radiusAt(u);
        const radius =
            rim * 1.012 + 0.055 + Math.sin(u * Math.PI * 7.0) * 0.018;
        const x = Math.cos(angle) * radius + gauss(rng, 0.022);
        const z = Math.sin(angle) * radius + gauss(rng, 0.022);
        const yy = y + gauss(rng, 0.022);
        const spark = rng() < 0.24;
        const size = spark ? 2.2 + rng() * 2.0 : 1.6 + rng() * 1.7;
        g.add(x, yy, z, 0.82, true, spark, size, rng());
    }
    return g;
}

/** 发光挂饰球 */
function buildOrnaments(rng: () => number, count = 148): OrnamentRecord {
    const palette: [number, number, number][] = [
        [1.0, 0.1, 0.08],
        [1.0, 0.54, 0.1],
        [1.0, 0.9, 0.68],
        [1.0, 0.18, 0.42],
    ];
    const weights = [4, 3, 2, 1];
    const pos: number[] = [];
    const col: number[] = [];
    const size: number[] = [];
    const phase: number[] = [];

    for (let i = 0; i < count; i++) {
        const u = Math.pow(rng(), 0.82) * 0.94 + 0.018;
        const y = BASE_Y + u * TREE_H + gauss(rng, 0.05);
        const rim = radiusAt(u) * (0.95 + rng() * 0.08);
        const angle = rng() * Math.PI * 2;
        const x = Math.cos(angle) * rim;
        const z = Math.sin(angle) * rim;

        // 加权抽取
        let acc = 0;
        const total = 10;
        const pick = rng() * total;
        let idx = 0;
        for (let k = 0; k < weights.length; k++) {
            acc += weights[k]!;
            if (pick <= acc) {
                idx = k;
                break;
            }
        }
        const c = palette[idx]!;
        const brightness = 0.82 + rng() * 0.18;
        pos.push(r3(x), r3(y), r3(z));
        col.push(r3(c[0] * brightness), r3(c[1] * brightness), r3(c[2] * brightness));
        size.push(r3(6.0 + rng() * 5.5));
        phase.push(r3(rng()));
    }
    return {
        position: new Float32Array(pos),
        color: new Float32Array(col),
        size: new Float32Array(size),
        phase: new Float32Array(phase),
        count,
    };
}

/** 树底冻结的光斑与雪尘 */
function buildGround(rng: () => number, count = 1250): OrnamentRecord {
    const pos: number[] = [];
    const col: number[] = [];
    const size: number[] = [];
    const phase: number[] = [];

    for (let i = 0; i < count; i++) {
        const angle = rng() * Math.PI * 2;
        let radius: number;
        if (i % 3 === 0) {
            radius = 2.3 + rng() * 2.4;
        } else {
            radius = 2.2 + 5.4 * Math.sqrt(rng());
        }
        const x = Math.cos(angle) * radius + gauss(rng, 0.1);
        const z = Math.sin(angle) * radius + gauss(rng, 0.1);
        const y = rng() * 0.1 + gauss(rng, 0.015);

        const warmth = rng();
        let c: [number, number, number];
        if (warmth < 0.16) c = [1.0, 0.7, 0.34];
        else if (warmth < 0.55) c = [0.58, 0.84, 1.0];
        else c = [0.86, 0.94, 1.0];

        const fade = clamp01(1.0 - (radius - 2.2) / 6.2) * 0.75 + 0.25;
        pos.push(r3(x), r3(y), r3(z));
        col.push(r3(c[0] * fade), r3(c[1] * fade), r3(c[2] * fade));
        size.push(r3(1.1 + rng() * 2.0));
        phase.push(r3(rng()));
    }
    return {
        position: new Float32Array(pos),
        color: new Float32Array(col),
        size: new Float32Array(size),
        phase: new Float32Array(phase),
        count,
    };
}

export interface ParticleTreeData {
    tree: ParticleRecord;
    garland: ParticleRecord;
    ornaments: OrnamentRecord;
    ground: OrnamentRecord;
    starY: number;
    total: number;
}

/**
 * 生成整棵粒子树的数据。
 * @param seed 随机种子，默认 20261224（与原项目一致）
 * @param foliageTarget 树叶粒子目标数，默认 12500
 */
export function buildParticleTree(
    seed = 20261224,
    foliageTarget = 12500
): ParticleTreeData {
    const rng = createRng(seed);
    const tree = buildFoliage(rng, Math.max(4200, foliageTarget));
    const garland = buildGarland(rng);
    const ornaments = buildOrnaments(rng);
    const ground = buildGround(rng);

    return {
        tree: tree.toRecord(),
        garland: garland.toRecord(),
        ornaments,
        ground,
        starY: r3(BASE_Y + TREE_H + 0.62),
        total: tree.count + garland.count + ornaments.count + ground.count,
    };
}
