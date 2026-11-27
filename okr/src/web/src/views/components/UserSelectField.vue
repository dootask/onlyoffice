<template>
    <div
        class="okr-user-select-field flex items-center flex-wrap"
        :class="disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'"
        @click="handleOpen">
        <div
            v-for="u in resolvedUsers"
            :key="u.userid"
            class="flex items-center shrink-0"
            :class="avatarName ? 'mr-12' : 'mr-2'">
            <n-avatar round :size="avatarSize" :src="u.userimg" />
            <span v-if="avatarName" class="ml-8 text-14 text-text-2">{{ u.nickname }}</span>
        </div>
        <div
            v-if="showAdd"
            class="flex items-center justify-center rounded-full border border-dashed border-text-4 text-text-4 shrink-0 leading-none"
            :style="{ width: avatarSize + 'px', height: avatarSize + 'px' }">
            <span :style="{ fontSize: Math.round(avatarSize * 0.6) + 'px' }">+</span>
        </div>
        <span
            v-else-if="!resolvedUsers.length && placeholder"
            class="text-14 text-text-4">{{ placeholder }}</span>
        <div
            v-if="clearable && !disabled && resolvedUsers.length"
            class="okr-user-select-clear ml-auto shrink-0 flex items-center justify-center w-[24px] h-[24px] rounded-full text-text-4"
            @click.stop="handleClear">
            <n-icon :size="16"><CloseCircle /></n-icon>
        </div>
    </div>
</template>

<script setup lang="ts">
import { selectUsers, fetchUsers } from "@dootask/tools"
import { CloseCircle } from "@vicons/ionicons5"

/**
 * 选人字段：替代原本借主程序实例渲染的 UserSelect。
 * 展示已选用户头像（fetchUsers 拉取），点击调用 selectUsers() 打开 DooTask 的选人弹窗。
 */
const props = defineProps({
    value: {
        type: Array as () => number[],
        default: () => [],
    },
    title: {
        type: String,
        default: "",
    },
    placeholder: {
        type: String,
        default: "",
    },
    // 0 表示不限制
    multipleMax: {
        type: Number,
        default: 0,
    },
    showDisable: {
        type: Boolean,
        default: false,
    },
    avatarSize: {
        type: Number,
        default: 22,
    },
    // 头像旁是否显示昵称（单选场景）
    avatarName: {
        type: Boolean,
        default: false,
    },
    // 空选时是否显示「+」添加图标
    addIcon: {
        type: Boolean,
        default: true,
    },
    disabled: {
        type: Boolean,
        default: false,
    },
    // 有已选时右边显示清除按钮（选人弹窗里清空等于取消，清空只能走这里）
    clearable: {
        type: Boolean,
        default: false,
    },
})

const emit = defineEmits(["update:value", "change"])

const resolvedUsers = ref<any[]>([])
const userCache = new Map<number, any>()

const ids = computed(() => (props.value || []).map(Number).filter((v) => v && v !== 0))

const showAdd = computed(() => props.addIcon && resolvedUsers.value.length === 0)

const resolve = async () => {
    const need = ids.value.filter((id) => !userCache.has(id))
    if (need.length) {
        try {
            const list = await fetchUsers(need)
            ;(list || []).forEach((u) => userCache.set(u.userid, u))
        } catch {
            // 拉取失败时用占位信息兜底
        }
    }
    resolvedUsers.value = ids.value.map(
        (id) => userCache.get(id) || { userid: id, nickname: "", userimg: "" }
    )
}

watch(ids, resolve, { immediate: true, deep: true })

const handleClear = () => {
    emit("update:value", [])
    emit("change", [])
}

const handleOpen = async () => {
    if (props.disabled) {
        return
    }
    try {
        const { users } = await selectUsers({
            selected: ids.value,
            title: props.title || undefined,
            max: props.multipleMax || undefined,
            includeDisabled: props.showDisable,
        })
        // 空数组视为取消，不覆盖原值
        if (users.length) {
            emit("update:value", users)
            emit("change", users)
        }
    } catch {
        // 取消选择或不在 DooTask 里，忽略
    }
}
</script>

<style lang="less" scoped>
.okr-user-select-clear:hover {
    color: var(--text-2);
}
</style>
