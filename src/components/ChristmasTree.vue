<template>
    <div
        ref="threeContainer"
        class="absolute top-0 left-0 z-[1] block h-screen w-full overflow-hidden bg-[#282c34]"
    ></div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, onUnmounted } from "vue";
import type { HandTrackingData } from "../mediapipe/types";
import { TreeExperience } from "../three/core/TreeExperience";

const props = defineProps<{
    handTrackingData: HandTrackingData | null;
    preloadImages?: string[] | null;
}>();

const emit = defineEmits<{
    (e: "tree-render-completed"): void;
    // 新增：把聚焦状态暴露给父组件，用于显示左右切换/返回 UI
    (e: "focus-change", status: { index: number; total: number }): void;
    (e: "focus-exit"): void;
}>();

const threeContainer = ref<HTMLDivElement | null>(null);
let experience: TreeExperience | null = null;

// Push hand tracking data into the experience for mode switching.
watch(
    () => props.handTrackingData,
    (data) => {
        experience?.setHandTrackingData(data ?? null);
    },
    { deep: true }
);

// 初始化三维体验，挂载 Three.js 场景并告知父组件准备完成
const initExperience = () => {
    if (!threeContainer.value) return;
    experience = new TreeExperience(threeContainer.value);
    experience.mount(props.preloadImages ?? undefined);
    if (props.handTrackingData) {
        experience.setHandTrackingData(props.handTrackingData);
    }
    emit("tree-render-completed");
};

// 统一的资源释放函数，确保 WebGL 资源和事件被清理
const disposeExperience = () => {
    experience?.destroy();
    experience = null;
};

/** 切换到上一张 / 下一张照片（仅 FOCUS 模式有效） */
const stepPhoto = (offset: number) => {
    if (!experience) return;
    experience.stepFocusedPhoto(offset);
    emit("focus-change", experience.focusStatus);
};

/** 退出聚焦，回到圣诞树界面 */
const exitFocus = () => {
    if (!experience) return;
    experience.exitFocus();
    emit("focus-exit");
};

/** 由父组件轮询或事件驱动时读取当前聚焦序号 */
const readFocusStatus = () => {
    if (!experience) return { index: -1, total: 0 };
    return experience.focusStatus;
};

defineExpose({ stepPhoto, exitFocus, readFocusStatus });

onMounted(initExperience);
onBeforeUnmount(disposeExperience);
onUnmounted(disposeExperience);
</script>
