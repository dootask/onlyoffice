<template>
    <OkrDrawer
        :show="props.show"
        width="720px"
        headless
        @update:show="(value) => { if (!value) emit('close') }"
        @after-leave="OkrDetailsMainRef?.closeDrawer()">
        <OkrDetailsMain
            ref="OkrDetailsMainRef"
            :show="props.show"
            :id="props.id"
            @close="() => { emit('close') }"
            @edit="(e) => { emit('edit', e) }"
            @getList="(e) => { emit('getList', e) }"
            @upData="(e) => { emit('upData', e) }"
            @openDetail="(id, userid) => { emit('openDetail', id, userid) }"/>
    </OkrDrawer>
</template>

<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import OkrDetailsMain from '@/views/components/OkrDetailsMain.vue'

const emit = defineEmits(['close', 'edit', 'upData', 'getList', 'openDetail'])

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

const getDetail = (type) => {
    OkrDetailsMainRef.value?.getDetail(type)
}

defineExpose({
    getDetail
})
</script>
