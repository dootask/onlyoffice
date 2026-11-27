<template>
    <!-- 目标详情抽屉；详情里点对齐目标时在上面再叠一层详情（关掉回到这一层），编辑等事件逐层往外传 -->
    <OkrDrawer
        :show="props.show"
        width="720px"
        headless
        @update:show="(value) => { if (!value) emit('close') }"
        @after-leave="handleAfterLeave">
        <OkrDetailsMain
            ref="OkrDetailsMainRef"
            :show="props.show"
            :id="props.id"
            @close="() => { emit('close') }"
            @edit="(e) => { emit('edit', e) }"
            @getList="(e) => { emit('getList', e) }"
            @upData="(e) => { emit('upData', e) }"
            @openDetail="openChild"/>
    </OkrDrawer>
    <OkrDetailsDrawer
        v-if="childId"
        :id="childId"
        :show="childShow"
        @close="() => { childShow = false }"
        @closed="() => { childId = 0 }"
        @edit="(e) => { emit('edit', e) }"
        @getList="(e) => { emit('getList', e) }"
        @upData="(e) => { emit('upData', e) }"/>
</template>

<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import OkrDetailsMain from '@/views/components/OkrDetailsMain.vue'

const emit = defineEmits(['close', 'closed', 'edit', 'upData', 'getList'])

const OkrDetailsMainRef = ref(null)

const props = defineProps({
    show: {
        type: Boolean,
        default: false,
    },
    id: {
        type: Number,
        default: 0,
    },
})

// 叠在上面的详情
const childId = ref(0)
const childShow = ref(false)

const openChild = (id) => {
    childId.value = Number(id)
    childShow.value = true
}

// 这一层关掉时，叠在上面的也一起关
watch(() => props.show, (value) => {
    if (!value) childShow.value = false
})

const handleAfterLeave = () => {
    OkrDetailsMainRef.value?.closeDrawer()
    emit('closed')
}

const getDetail = (type) => {
    OkrDetailsMainRef.value?.getDetail(type)
}

defineExpose({
    getDetail
})
</script>
