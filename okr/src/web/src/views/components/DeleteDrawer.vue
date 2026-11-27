<template>
    <OkrDrawer :show="show" :title="$t('离职/删除人员') + ' OKR'" width="998px" @update:show="(value) => emit('update:show', value)">
        <DeleteMain @close="(e, id) => emit('close', e, id)" />
    </OkrDrawer>
</template>
<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import DeleteMain from './DeleteMain.vue'

defineProps({
    show: { type: Boolean, default: false },
})

const emit = defineEmits(['update:show', 'close'])
</script>
