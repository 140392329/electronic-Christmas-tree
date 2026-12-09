import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { ThreeCore } from "../types";

/**
 * 后期处理管线：组合 RenderPass 与 BloomPass，输出带辉光的画面。
 */
export class PostProcessingPipeline {
    private core: ThreeCore;
    private bloomPass: UnrealBloomPass | null;

    constructor(core: ThreeCore) {
        this.core = core;
        this.bloomPass = null;
    }

    /**
     * 创建 EffectComposer，并挂载渲染通道与 Bloom 辉光。
     */
    createComposer() {
        const { scene, camera, renderer } = this.core;
        const renderScene = new RenderPass(scene, camera);

        const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            1.5,
            0.4,
            0.85
        );
        bloomPass.threshold = 0.65;
        bloomPass.strength = 0.5;
        bloomPass.radius = 0.4;
        this.bloomPass = bloomPass;

        const composer = new EffectComposer(renderer);
        composer.addPass(renderScene);
        composer.addPass(bloomPass);
        return composer;
    }

    /**
     * 按当前模式调节辉光强度。
     *
     * FOCUS 模式下照片会被放大并正对镜头，照片本身属于亮色区域，
     * 会在 Bloom 里被当作高光再次泛光，导致整张照片被洗白、看不清内容。
     * 因此聚焦时把辉光压到很低，退出聚焦后恢复原值。
     */
    setBloomForMode(mode: "TREE" | "SCATTER" | "FOCUS") {
        if (!this.bloomPass) return;
        const target = mode === "FOCUS" ? 0.12 : 0.5;
        const threshold = mode === "FOCUS" ? 0.92 : 0.65;
        // 逐帧平滑过渡，避免辉光突变
        this.bloomPass.strength += (target - this.bloomPass.strength) * 0.12;
        this.bloomPass.threshold +=
            (threshold - this.bloomPass.threshold) * 0.12;
    }
}
