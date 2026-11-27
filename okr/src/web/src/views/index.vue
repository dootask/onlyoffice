<template >
    <div class="page-okr" ref="pageOkrRef">
        <div class="okr-head">
            <div class="okr-left">
                <h2>OKR {{ $t(pageTitle) }}</h2>
                <div class="okr-app-refresh" v-if="!loadIng" @click="reLoadList"><i class="okrfont">&#xe6ae;</i></div>
            </div>
            <n-input
                v-if="!isAnalysisTab"
                v-model:value="searchObject"
                class="okr-search"
                clearable
                :placeholder="$t('请输入目标 (O)')">
                <template #prefix><i class="okrfont text-text-3">&#xe6f8;</i></template>
            </n-input>
            <div class="okr-right">
                <n-button v-if="!isAnalysisTab" class="add-button" @click="handleAdd" circle>
                    <n-spin size="small" :show="btnLoading>0">
                        <i class="okrfont">&#xe6f2;</i>
                    </n-spin>
                </n-button>
                <n-popover
                    class="okr-more-button-popover"
                    :show="moreButtonPopoverShow"
                    @clickoutside="moreButtonPopoverShow = false"
                    placement="bottom"
                    trigger="manual"
                    raw
                    :show-arrow="true">
                    <template #trigger>
                        <n-button class="more-button" @click="moreButtonPopoverShow = !moreButtonPopoverShow" circle>
                            <i class="okrfont">&#xe6e9;</i>
                        </n-button>
                    </template>
                    <div class="flex flex-col">
                        <p @click="[handleArchiveShow(), moreButtonPopoverShow=false]"> {{ $t('已归档') }} OKR</p>
                        <p v-if="isAdmin || isDepartmentOwner" @click="[handleDeleteShow(), moreButtonPopoverShow=false]"> {{ $t('离职/删除人员') }} OKR</p>
                        <p v-if="isAdmin" @click="[handleSettingShow(), moreButtonPopoverShow=false]"> {{ $t('设置') }}</p>
                    </div>
                </n-popover>
            </div>
        </div>
        <!-- 页签用分段切换（放不下时左右滑）；下面的 n-tabs 只负责切换内容，隐藏它自己的页签栏 -->
        <div class="okr-seg-scroll">
            <OkrSegment size="large" :value="tabsName" :options="tabList" @update:value="changeTabs" />
        </div>
        <div class="okr-tabs">
            <n-tabs type="line" :value="tabsName" animated>
                <n-tab-pane :tab="$t('我创建的')" name="created">
                    <div class="okr-scrollbar">
                        <Icreated ref="ICreatedRef" :searchObject="searchObject" :btnLoading="btnLoading > 0" @edit="handleEdit" @add="handleAdd"/>
                    </div>
                </n-tab-pane>
                <n-tab-pane :tab="$t('我参与的')" name="engage">
                    <div class="okr-scrollbar">
                        <OkrParticipant ref="OkrParticipantRef" :searchObject="searchObject" @edit="handleEdit"/>
                    </div>
                </n-tab-pane>
                <n-tab-pane :tab="$t('部门') + ' OKR'" name="dept">
                    <div class="okr-scrollbar">
                        <OkrDepartment ref="OkrDepartmentRef" :searchObject="searchObject" @edit="handleEdit"/>
                    </div>
                </n-tab-pane>
                <n-tab-pane :tab="$t('我关注的')" name="attention">
                    <div class="okr-scrollbar">
                        <OkrFollow ref="OkrFollowRef" :searchObject="searchObject" @edit="handleEdit"/>
                    </div>
                </n-tab-pane>
                <n-tab-pane :tab="'OKR ' + $t('复盘')" name="review">
                    <div class="okr-scrollbar">
                        <OkrReplay ref="OkrReplayRef" :searchObject="searchObject" @edit="handleEdit"/>
                    </div>
                </n-tab-pane>
                <n-tab-pane v-if="isAdmin" :tab="'OKR ' + $t('结果分析')" name="analysis">
                    <div class="okr-scrollbar">
                        <Analysis ref="OkrAnalysisRef" embed/>
                    </div>
                </n-tab-pane>
            </n-tabs>
        </div>
    </div>

    <!-- 添加Okr -->
    <AddOkrsDrawer v-model:show="addShow" :edit="edit" :editData="editData" @close="handleClose"></AddOkrsDrawer>

    <!-- 已归档 -->
    <ArchiveDrawer v-model:show="archiveShow" @close="handleClose"></ArchiveDrawer>

    <!-- 离职/删除人员OKR -->
    <DeleteDrawer v-model:show="deleteShow" @close="handleClose"></DeleteDrawer>

    <!-- 设置 -->
    <SettingDrawer v-model:show="settingShow" @close="()=>{ settingShow = false }"></SettingDrawer>

    <!-- 强提示 -->
    <TipsModal :show="showModal" :content="tipsContent" @close="() => { showModal = false }"></TipsModal>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import OkrSegment from '@/components/OkrSegment.vue'
import AddOkrsDrawer from './components/AddOkrsDrawer.vue'
import ArchiveDrawer from './components/ArchiveDrawer.vue'
import DeleteDrawer from './components/DeleteDrawer.vue'
import SettingDrawer from './components/SettingDrawer.vue'
import Icreated from '@/views/manage/Icreated.vue'
import OkrReplay from '@/views/manage/OkrReplay.vue'
import OkrFollow from '@/views/manage/OkrFollow.vue'
import OkrParticipant from '@/views/manage/OkrParticipant.vue'
import OkrDepartment from './manage/OkrDepartment.vue';
import Analysis from '@/views/analysis.vue'
import { useRouter, useRoute } from 'vue-router'
import TipsModal from '@/views/components/TipsModal.vue';
import { getUserInfo } from '@/api/modules/user'
import { UserStore } from '@/store/user'

const isAdmin = UserStore().auth().isAdmin
const isDepartmentOwner = UserStore().auth().isDepartmentOwner

const router = useRouter()
const pageTitle = ref("管理")
const loadIng = ref(false)
const route = useRoute()
const pageOkrRef = ref(null)
const ICreatedRef = ref(null)
const OkrParticipantRef = ref(null)
const OkrDepartmentRef = ref(null)
const OkrFollowRef = ref(null)
const OkrReplayRef = ref(null)
const OkrAnalysisRef = ref(null)

// 分析（OKR 结果）标签页：搜索框 / 新增按钮对该页无意义，需隐藏
const isAnalysisTab = computed(() => tabsName.value === 'analysis')

const addShow = ref(false)
const archiveShow = ref(false)
const deleteShow = ref(false)
const settingShow = ref(false)
const moreButtonPopoverShow = ref(false)
const edit = ref(false)
const searchObject = ref('')
const tabsName = ref('created')

const showModal = ref(false)
const tipsContent = ref('')
const btnLoading = ref(0)

let editData = {}

watch(route,(newValue)=>{
    nextTick(()=>{
        if(newValue.query.active == undefined && OkrFollowRef.value != null){
            OkrFollowRef.value.getList('search')
        }
    })
},{immediate:true})

if (route.query.active == undefined) {
    router.replace({
        path: route.path,
        query: { active: tabsName.value }
    })
} else {
    tabsName.value = route.query.active + ''
}

const tabList = computed(() => [
    { value: 'created', label: $t('我创建的') },
    { value: 'engage', label: $t('我参与的') },
    { value: 'dept', label: $t('部门') + ' OKR' },
    { value: 'attention', label: $t('我关注的') },
    { value: 'review', label: 'OKR ' + $t('复盘') },
    ...(isAdmin ? [{ value: 'analysis', label: 'OKR ' + $t('结果分析') }] : []),
])

const changeTabs = (e) => {
    searchObject.value = ''
    tabsName.value = e
    router.replace({
        path: route.path,
        query: { active: e }
    })
}

const reLoadList = () => {
    loadIng.value = true;
    //重新获取列表
   if (tabsName.value == 'created' ) {
        ICreatedRef.value.resetGetList('search')
    }
    if (tabsName.value == 'engage') {
        OkrParticipantRef.value.resetGetList('search')
    }
    if (tabsName.value == 'dept') {
        OkrDepartmentRef.value.resetGetList('search')
    }
    if (tabsName.value == 'attention') {
        OkrFollowRef.value.resetGetList('search')
    }
    if (tabsName.value == 'review') {
        OkrReplayRef.value.resetGetList('search')
    }
    if (tabsName.value == 'analysis') {
        OkrAnalysisRef.value?.refresh()
    }
    setTimeout(()=>{
        loadIng.value = false;
    },300)
}

//编辑
const handleEdit = (data) => {
    addShow.value = true
    edit.value = true
    editData = data
}

//添加OKR
const handleAdd = () => {
    btnLoading.value = 1
    getUserInfo()
        .then(({ data }) => {
            if (data.identity[0] != "admin" && data.department && data.department.length == 0) {
                tipsContent.value = $t("您当前未加入任何部门，不能发起！")
                showModal.value = true
            } else {
                addShow.value = true
            }
        })
        .catch()
        .finally(() => {
            setTimeout(() => {
                btnLoading.value = 0
            }, 300)
        })
}

const handleClose = (e, id) => {

    //重新获取列表
    if (tabsName.value == 'created' && e == 1) {
        ICreatedRef.value.resetGetList('search')
    }
    if (tabsName.value == 'engage' && e == 1) {
        OkrParticipantRef.value.resetGetList('search')
    }
    if (tabsName.value == 'dept' && e == 1) {
        OkrDepartmentRef.value.resetGetList('search')
    }
    if (tabsName.value == 'attention' && e == 1) {
        OkrFollowRef.value.resetGetList('search')
    }

    //更新单条数据
    if (tabsName.value == 'created' && e == 2) {
        ICreatedRef.value.upData(id)
    }
    if (tabsName.value == 'engage' && e == 2) {
        OkrParticipantRef.value.upData(id)
    }
    if (tabsName.value == 'dept' && e == 2) {
        OkrDepartmentRef.value.upData(id)
    }
    if (tabsName.value == 'attention' && e == 2) {
        OkrFollowRef.value.upData(id)
    }

    edit.value = false
    editData = {}
    addShow.value = false
}

// 已归档
const handleArchiveShow = () => {
    archiveShow.value = true
}

// 已离职删除人员
const handleDeleteShow = () => {
    deleteShow.value = true
}

// 设置
const handleSettingShow = () => {
    settingShow.value = true
}
</script>

<style lang="less" scoped>
.page-okr {
    @apply absolute top-0 bottom-0 left-0 right-0 flex flex-col pb-16;
    // 左右边距和胶囊离右边的距离一致；没有胶囊时 16
    padding-left: var(--capsule-right, 16px);
    padding-right: var(--capsule-right, 16px);
    // 标题行（32 高）和胶囊同一条中线；没有胶囊时上边距 16
    padding-top: calc(var(--capsule-top, 32px) + var(--capsule-height, 0px) / 2 - var(--status-bar-height, 0px) - 16px);

    &:before {
        content: "";
        height: var(--status-bar-height, 0);
    }

    &:after {
        content: "";
        height: var(--navigation-bar-height, 0);
    }

    // 宽屏：标题｜搜索框（宽 160）｜＋｜更多；窄屏：搜索框换到标题下一行，上下间距相等
    .okr-head {
        @apply flex flex-wrap items-center;
        column-gap: 8px;

        .okr-left {
            @apply flex items-center flex-1 w-0;
            height: 32px;

            h2 {
                @apply text-foreground text-18 font-semibold truncate;
                line-height: 32px;
            }
        }

        .okr-search {
            width: 160px;
            --n-border-radius: 16px !important;

            @media (max-width: 767px) {
                @apply order-last w-full;
                margin-top: 12px;
                margin-bottom: 12px;
                --n-height: 40px !important;
                --n-border-radius: 10px !important;
                --n-font-size: 16px !important;
            }
        }

        .okr-right {
            @apply flex items-center;
            gap: 8px;
            // 右边让开胶囊，留 12 的间距（页面右边距已等于胶囊离右边的距离）；没有胶囊时不让
            margin-right: calc(var(--capsule-width, -12px) + 12px);

            .add-button,
            .more-button {
                width: 32px;
                height: 32px;

                i {
                    @apply text-16 text-text-2;
                }
            }
        }
    }

    .okr-seg-scroll {
        @apply overflow-x-auto shrink-0 mt-16;
        scrollbar-width: none;
        // 横向滑动时左右贴到页面边缘
        margin-left: calc(var(--capsule-right, 16px) * -1);
        margin-right: calc(var(--capsule-right, 16px) * -1);
        padding-left: var(--capsule-right, 16px);
        padding-right: var(--capsule-right, 16px);

        &::-webkit-scrollbar {
            display: none;
        }

        @media (max-width: 767px) {
            @apply mt-0;
        }
    }

    .okr-tabs {
        @apply flex-1 relative mt-16;

        :deep(.n-tabs) {
            @apply absolute left-0 right-0 top-0 bottom-0;

            .n-tabs-nav {
                display: none;
            }

            .n-tabs-pane-wrapper {
                @apply flex-1 relative;

                .n-tab-pane {
                    @apply max-h-full absolute left-0 right-0 top-0 bottom-0 p-0;

                    .okr-scrollbar {
                        @apply absolute left-0 right-0 top-0 bottom-0;
                    }
                }
            }
        }
    }
}
</style>
