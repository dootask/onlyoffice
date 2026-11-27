<template>
    <OkrDrawer
        :show="show"
        :title="(edit ? $t('编辑') : $t('添加')) + ' Objective'"
        width="600px"
        @update:show="(value) => emit('update:show', value)"
        @afterEnter="addOkrsRef.showDrawer()">
        <AddOkrsMain
            ref="addOkrsRef"
            :edit="edit"
            :editData="editData"
            @close="(e, id) => emit('close', e, id)"
            @loadIng="(e) => (loadIng = e)" />
        <template #footer>
            <n-button class="max-md:!hidden" @click="emit('update:show', false)">
                {{ $t('取消') }}
            </n-button>
            <n-button :loading="loadIng" type="primary" @click="addOkrsRef.handleSubmit()">
                {{ $t('提交') }}
            </n-button>
        </template>
    </OkrDrawer>
</template>
<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import AddOkrsMain from './AddOkrsMain.vue'

defineProps({
    show: { type: Boolean, default: false },
    edit: { type: Boolean, default: false },
    editData: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['update:show', 'close'])

const loadIng = ref(false)
const addOkrsRef = ref(null)
</script>
