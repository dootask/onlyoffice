<template>
    <!--
        目标详情，宽窄同一套单栏：标题栏（关闭｜目标详情｜讨论、编辑、更多）→ 状态、标题、属性 → KR → 分段（对齐目标 / 动态 / 复盘）
        抽屉里和独立页面共用；独立页面（single）没有关闭按钮
    -->
    <div class="okr-detail">
        <div class="okr-detail-bar">
            <button v-if="!single" class="okr-detail-bar-btn okr-drawer-close" type="button" @click="closeModal">
                <n-icon class="md:hidden" size="22" :component="ChevronBack" />
                <n-icon class="max-md:hidden" size="18" :component="Close" />
            </button>
            <span class="okr-detail-bar-title" :class="{ 'okr-detail-bar-title--single': single }">{{ $t('目标详情') }}</span>
            <n-tooltip v-if="inDooTask" trigger="hover">
                <template #trigger>
                    <button class="okr-detail-bar-btn" type="button" :disabled="!detailData.dialog_id" @click="openComment">
                        <n-icon size="20" :component="ChatbubbleEllipsesOutline" />
                    </button>
                </template>
                {{ $t('打开讨论') }}
            </n-tooltip>
            <button v-if="canEdit" class="okr-detail-bar-btn" type="button" @click="handleEdit">
                <i class="okrfont text-18">&#xe779;</i>
            </button>
            <n-popover placement="bottom-end" :show="showPopover" trigger="manual" @clickoutside="handleClosePopover">
                <template #trigger>
                    <button class="okr-detail-bar-btn" type="button" @click="showPopover = !showPopover">
                        <n-icon size="20" :component="EllipsisHorizontal" />
                    </button>
                </template>
                <div class="okr-detail-menu">
                    <p @click="handleFollowOkr">{{ detailData.is_follow ? $t('取消关注') : $t('关注目标') }}</p>
                    <p v-if="detailData.completed == '0'" @click="handleCancel">{{ detailData.canceled == '0' ? $t('取消目标') : $t('重启目标') }}</p>
                    <p @click="handleWarningShow(2)">{{ detailData.status == '1' ? $t('还原归档') : $t('归档') }}</p>
                    <p class="text-danger-text" @click="handleWarningShow(1)">{{ $t('删除') }}</p>
                </div>
            </n-popover>
        </div>

        <n-scrollbar ref="scrollbarRef" class="flex-1" :on-scroll="onScroll">
            <div id="detailTop" class="okr-detail-content">
                <img v-if="detailData.completed == '1'" class="absolute right-0 top-0 z-[1] pointer-events-none" src="@/assets/images/icon/complete.png" />

                <div class="flex flex-wrap items-center gap-[6px]">
                    <n-tag v-if="detailData.completed == '1'" type="success">{{ $t('已完成') }}</n-tag>
                    <n-tag v-if="detailData.canceled == '1'">{{ $t('已取消') }}</n-tag>
                    <n-tag v-if="detailData.status == '1'">{{ $t('已归档') }}</n-tag>
                    <n-tag v-if="detailData.type">{{ detailData.type == '1' ? $t('承诺型') : $t('挑战性') }}</n-tag>
                    <n-tag v-if="detailData.ascription">{{ detailData.ascription == '2' ? $t('个人') : $t('部门') }}</n-tag>
                </div>

                <h3 class="okr-detail-title">
                    <span v-if="detailData.priority" class="okr-detail-priority" :class="pStatus(detailData.priority)">{{ detailData.priority }}</span>{{ detailData.title }}
                </h3>

                <div class="okr-detail-meta">
                    <span class="okr-detail-meta-key">{{ detailData.ascription == '2' ? $t('负责人') : $t('部门') }}</span>
                    <span>{{ detailData.alias && detailData.alias.join(',') }}</span>

                    <span class="okr-detail-meta-key">{{ $t('起止时间') }}</span>
                    <span class="flex flex-wrap items-center gap-[6px]">
                        <span v-if="detailData.start_at">{{ utils.GoDate(detailData.start_at || 0) }} ~ {{ utils.GoDate(detailData.end_at || 0) }}</span>
                        <template v-if="detailData.completed == '0' && detailData.canceled == '0' && detailData.end_at">
                            <n-tag v-if="within24Hours(detailData.end_at)" type="info"><i class="okrfont text-14 mr-4">&#xe71d;</i>{{ expiresFormat(detailData.end_at) }}</n-tag>
                            <n-tag v-if="isOverdue(detailData)" type="error">{{ $t('超期未完成') }}</n-tag>
                        </template>
                    </span>

                    <template v-if="detailData.score > -1">
                        <span class="okr-detail-meta-key">{{ $t('评分') }}</span>
                        <span>{{ detailData.score }}{{ $t('分') }}</span>
                    </template>
                </div>

                <h4 class="okr-detail-section">KR<span v-if="detailData.key_results?.length" class="okr-detail-section-count">{{ detailData.key_results.length }}</span></h4>

                <div class="flex flex-col gap-[8px]">
                    <div class="okr-detail-kr" v-for="(item, index) in detailData.key_results" :key="item.id">
                        <div class="flex items-start gap-[8px]">
                            <span class="text-primary-text text-12 font-medium leading-[21px] shrink-0">KR{{ index + 1 }}</span>
                            <h4 class="text-foreground text-14 font-normal leading-[21px] break-all">{{ item.title }}</h4>
                        </div>
                        <div class="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] mt-8 text-12 text-text-3">
                            <div v-if="inDooTask && detailData.completed == '0' && detailData.canceled == '0' || item.participant != ''" class="flex items-center">
                                <div class="flex items-start max-w-[104px] h-[26px] overflow-hidden">
                                    <UserSelectField
                                        :value="participantIds(item)"
                                        :title="$t('选择参与人')"
                                        :avatar-size="20"
                                        :disabled="participantDisabled(item)"
                                        @change="(ids) => onParticipantChange(item, index, ids)" />
                                </div>
                                <div v-if="item.participant.split(',').length > 4" class="w-[20px] h-[20px] rounded-full bg-brand flex items-center justify-center text-white text-12">
                                    <span class="scale-[0.8333] origin-center whitespace-nowrap">+{{ item.participant.split(',').length - 4 }}</span>
                                </div>
                            </div>
                            <span class="flex items-center gap-[4px]">
                                <i class="okrfont text-12">&#xe6e8;</i>{{ utils.GoDate(item.start_at || 0) }} ~ {{ utils.GoDate(item.end_at || 0) }}
                            </span>
                            <span v-if="expiresFormat(item.end_at) && detailData.completed == '0' && detailData.canceled == '0'" :class="{ 'text-danger-text': isOverdue(item) }">{{ expiresFormat(item.end_at) }}</span>
                        </div>
                        <div class="okr-detail-kr-actions">
                            <div @click="handleSchedule(item.id, item.progress, item.progress_status, item.score)">
                                <n-progress class="okr-detail-kr-ring" type="circle" :show-indicator="false" :offset-degree="180" :stroke-width="15" :color="colorStatus(item.progress_status)" status="success" :percentage="item.progress" />
                                {{ item.progress }}%
                            </div>
                            <div @click="handleConfidence(item.id, item.confidence, item.score)">
                                <template v-if="item.confidence == '0'"><i class="okrfont text-16 text-text-3">&#xe67c;</i>{{ $t('信心') }}</template>
                                <template v-else><i class="okrfont text-16 text-[#FFA25A]">&#xe674;</i>{{ item.confidence }}</template>
                            </div>
                            <n-tooltip trigger="hover" :disabled="item.kr_score == '0' && item.score == -1">
                                <template #trigger>
                                    <div @click="handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)">
                                        <template v-if="item.kr_score == '0'"><i class="okrfont text-16 text-text-3">&#xe67d;</i>{{ $t('评分') }}</template>
                                        <template v-else><img :src="utils.apiUrl(fenSvg)" />{{ item.kr_score }}{{ $t('分') }}</template>
                                    </div>
                                </template>
                                <div class="flex items-center gap-[36px] text-12">
                                    <p>{{ $t('负责人自评分数：') }}<span class="text-primary-text">{{ item.score }}</span></p>
                                    <p v-if="item.kr_score != '0'">{{ $t('上级评分分数：') }}<span class="text-primary-text">{{ item.superior_score }}</span></p>
                                </div>
                            </n-tooltip>
                        </div>
                    </div>
                </div>

                <OkrSegment class="mt-24" :block="narrow" :value="navActive" :options="navOptions" @update:value="handleNav" />

                <div class="mt-12">
                    <template v-if="navActive == 4">
                        <p v-if="canEdit" class="okr-detail-link mb-12" @click="() => { selectAlignmentShow = true }">
                            <i class="okrfont text-14 mr-4">&#xe779;</i>{{ $t('修改对齐目标') }}
                        </p>
                        <AlignTarget
                            ref="AlignTargetRef"
                            :value="props.show"
                            :id="props.id"
                            :progressShow="true"
                            :userid="detailData.userid"
                            :cancelShow="canEdit"
                            @unalign="handleUnalign"
                            @openDetail="openDetail"/>
                    </template>

                    <template v-if="navActive == 1">
                        <div class="flex text-start py-8" v-for="item in logList" :key="item.id">
                            <userAvatar :userUrl="(item.user_avatar || '').replace(':///', globalStore.baseUrl + '/')" :disable="item.user_disable_at"></userAvatar>
                            <div class="flex flex-col gap-3">
                                <p class="text-14 leading-[16px]"><span :class="item.user_disable_at != '' ? 'opacity-80 line-through text-text-2' : 'text-primary-text'">{{ item.user_nickname }}</span>
                                <span class="text-12 text-text-3 ml-8">{{ utils.GoDateHMS(item.created_at) }}</span></p>
                                <p class="text-14 leading-[18px] text-foreground">{{ item.content }}</p>
                            </div>
                        </div>
                        <p v-if="!logList.length && !loadIngR" class="okr-detail-empty">{{ $t('暂无动态') }}</p>
                        <p v-if="logListLastPage > logListPage && !loadIngR" class="okr-detail-more" @click="nextLogList">{{ $t('点击加载更多') }}</p>
                    </template>

                    <template v-if="navActive == 2">
                        <p v-if="userInfo.userid == detailData.userid && detailData.status == '0'" class="okr-detail-link mb-12" :class="{ 'opacity-50': detailData.score < 0 }" @click="handleAddMultiple">
                            <i class="okrfont text-16 mr-4">&#xe6f2;</i>{{ $t('添加复盘') }}
                        </p>
                        <div class="flex flex-col gap-3" v-if="replayList.length">
                            <div class="flex items-center justify-between cursor-pointer py-4" v-for="item in replayList" :key="item.id" @click="handleCheckMultiple(item.id)">
                                <h4 class="text-14 text-foreground font-normal">{{ $t('复盘') }} ({{ utils.GoDate(item.created_at) }})</h4>
                                <p class="text-12 text-text-3">{{ utils.GoDateHMS(item.created_at) }}</p>
                            </div>
                        </div>
                        <p v-if="replayList.length == 0 && !loadIngR && !(userInfo.userid == detailData.userid && detailData.status == '0')" class="okr-detail-empty">{{ $t('暂无数据') }}</p>
                        <p v-if="replayListLastPage > replayListPage && !loadIngR" class="okr-detail-more" @click="nextReplayList">{{ $t('点击加载更多') }}</p>
                    </template>

                    <div v-if="loadIngR" class="flex justify-center py-24">
                        <n-spin size="small" />
                    </div>
                </div>
            </div>
        </n-scrollbar>
    </div>

    <!-- 对齐目标 -->
    <SelectAlignment
        :value="selectAlignmentShow"
        :editData="detailData.align_objective"
        @close="() => { selectAlignmentShow = false }"
        @submit="submitSelectAlignment"/>

    <!-- 更新进度   -->
    <DegreeOfCompletion
        v-model:show="degreeOfCompletionShow"
        :id="degreeOfCompletionId"
        :progress="degreeOfCompletionProgress"
        :progress_status="degreeOfCompletionProgressStatus"
        @close="handleCloseDedree"/>

    <!-- 更新信心 -->
    <Confidences
        :id="confidencesId"
        :confidence="confidence"
        v-model:show="confidenceShow"
        @close="handleCloseConfidenes"/>

    <!-- 更新评分 -->
    <MarkVue
        v-model:show="markShow"
        :id="markId"
        :score="score"
        :superior_score="superiorScore"
        :inputShow="inputShow"
        :canOwnerUpdateScore="canOwnerUpdateScore"
        :canSuperiorUpdateScore="canSuperiorUpdateScore"
        :userid="detailData.userid"
        :superiorUser="superiorUser"
        @close="handleCloseMarks"/>

    <!-- 强提示 -->
    <TipsModal
        :show="showModal"
        :color="tipsColor"
        :icon="tipsIcon"
        :tipsClose="tipsClose"
        :content="tipsContent"
        @close="handleTipsClose"
        @reset="handleTipsreset"/>

    <!-- 提示窗 -->
    <WarningPopup
        v-model:show="WarningShow"
        :title="OTitle"
        :content="OContent"
        @submit="handleSubmit"
        @close="WarningShow = false"/>
</template>

<script setup lang="ts">
import { ChatbubbleEllipsesOutline, ChevronBack, Close, EllipsisHorizontal } from '@vicons/ionicons5'
import OkrSegment from '@/components/OkrSegment.vue'
import { useNarrow } from '@/utils/narrow'
import { getOkrDetail, okrFollow, getLogList, getReplayList, okrCancel, alignUpdate, participantUpdate, okrArchive, okrDelete, okrArchiveRestore } from '@/api/modules/okrList'
import AlignTarget from "@/views/components/AlignTarget.vue";
import utils from '@/utils/utils';
import { useMessage } from "@/utils/messageAll"
import SelectAlignment from '@/views/components/SelectAlignment.vue'
import DegreeOfCompletion from '@/views/components/DegreeOfCompletion.vue'
import Confidences from '@/views/components/Confidences.vue';
import MarkVue from '@/views/components/Marks.vue';
import TipsModal from '@/views/components/TipsModal.vue';
import WarningPopup from '@/views/components/WarningPopup.vue';
import userAvatar from './userAvatar.vue';

import { GlobalStore } from '@/store';
import { UserStore } from '@/store/user'
import webTs from '@/utils/web';
import fenSvg from '@/assets/images/icon/fen.svg';
import { openDialog } from "@dootask/tools"
import { useHostedFlag } from "@/utils/dootask"
import UserSelectField from "./UserSelectField.vue"

// 在 DooTask 里才能使用它的选人、打开会话能力
const inDooTask = useHostedFlag()

const userInfo = UserStore().info
const canEdit = computed(() => detailData.value.canceled == '0' && detailData.value.completed == '0' && userInfo.userid == detailData.value.userid)
const globalStore = GlobalStore()
// 分段：4 对齐目标、1 动态、2 复盘（KR 常驻在上面，讨论在标题栏）
const navActive = ref(4)
const narrow = useNarrow()
const navOptions = computed(() => [
    { label: $t('对齐目标'), value: 4 },
    { label: $t('动态'), value: 1 },
    { label: $t('复盘'), value: 2 },
])
const loadIng = ref(false)
const loadIngR = ref(false)
const showPopover = ref(false)
const detailData = ref<any>({})
const message = useMessage()
const showModal = ref(false)
const tipsContent = ref('')
const tipsColor = ref('text-danger-text')
const tipsIcon = ref(1)
const tipsClose = ref(0)
const scrollbarRef = ref(null)

const WarningShow = ref(false);
const OTitle = ref('');
const OContent = ref('');
const OType = ref(0);

const logListPage = ref(1)
const logListLastPage = ref(99999)
const logList = ref<any>([])

const replayListPage = ref(1)
const replayListLastPage = ref(99999)
const replayList = ref([])


const selectAlignmentShow = ref(false)
const AlignTargetRef = ref(null)

const degreeOfCompletionShow = ref(false)
const degreeOfCompletionId = ref(0)
const degreeOfCompletionProgress = ref(0)
const degreeOfCompletionProgressStatus = ref(0)

const confidenceShow = ref(false)
const confidencesId = ref(0)
const confidence = ref(0)

const markShow = ref(false)
const markId = ref(0)
const openMarkId = ref(0)
const score = ref(0)
const superiorScore = ref(0)
const superiorUser = ref(0)
const inputShow = ref(false)
const canOwnerUpdateScore = ref(false)
const canSuperiorUpdateScore = ref(false)

const nowInterval = ref<any>(null)
const nowTime = ref(0)


const emit = defineEmits(['close', 'edit', 'upData', 'isFollow', 'canceled', 'getList', 'openDetail', 'getDetail'])

const props = defineProps({
    show: {
        type: Boolean,
        default: false,
    },
    single: {
        type: Boolean,
        default: false,
    },
    id: {
        type: Number,
        default: 0,
    },
})

// 明细
const getDetail = (type) => {
    if (type == 'first') loadIng.value = true
    getOkrDetail({
        id: props.id,
    }).then(({ data }) => {
        detailData.value = type == 'first' ? data : {}
        if (type != 'first') {
            nextTick(() => {
                detailData.value = data
                emit('isFollow', detailData.value.is_follow)
                emit('getDetail', detailData.value)
                emit('canceled', detailData.value.canceled)
                if (navActive.value == 2) {
                    replayListPage.value = 1
                    replayList.value = []
                    handleGetReplayList()
                }
                if (type == 'openMark') {
                    detailData.value.key_results.map((item) => {
                        if (item.id == openMarkId.value) {
                            handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)
                        }
                    })
                    openMarkId.value = 0
                }
            })
        } else {
            emit('isFollow', detailData.value.is_follow)
            emit('getDetail', detailData.value)
            emit('canceled', detailData.value.canceled)
            if (navActive.value == 2) {
                replayListPage.value = 1
                replayList.value = []
                handleGetReplayList()
            }
        }
    })
        .catch(({ msg }) => {
            tipsContent.value = msg
            tipsColor.value = 'text-warning'
            tipsIcon.value = 2
            tipsClose.value = 1
            showModal.value = true

        })
        .finally(() => {
            if (type == 'first') loadIng.value = false
        })
}

// 关注
const handleFollowOkr = () => {
    loadIng.value = true
    showPopover.value = false
    okrFollow({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('操作成功'))
        emit('upData', detailData.value.id)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}



//
const handleNav = (index) => {
    navActive.value = index
    if (navActive.value == 1) {
        logListPage.value = 1
        logList.value = []
        handleGetLogList()
    }
    if (navActive.value == 2) {
        replayListPage.value = 1
        replayList.value = []
        handleGetReplayList()
    }
}

// 滚到底时动态自动加载下一页
const onScroll = (e) => {
    if (navActive.value != 1 || logListLastPage.value <= logListPage.value) {
        return
    }
    if (e.target.scrollTop + e.target.offsetHeight + 10 >= e.target.scrollHeight) {
        // 重新请求数据
        if (!loadIngR.value) {
            logListPage.value++
            handleGetLogList()
        }
    }
}

// 日志下一页
const nextLogList = (e) => {
    if (!loadIngR.value) {
        logListPage.value++
        handleGetLogList()
    }
}

// 日志列表
const handleGetLogList = () => {
    if (logListLastPage.value >= logListPage.value) {
        loadIngR.value = true
        getLogList({
            id: detailData.value.id,
            page: logListPage.value,
            page_size: 10,
        }).then(({ data }) => {
            data.data.map(item => {
                if (item.content.includes('创建OKR')) {
                    item.content = $t('创建') + ' OKR'
                }
                if (item.content.includes('修改O目标标题')) {
                    item.content = $t('修改O目标标题') + ": " + item.records.title_change[0] + ' => ' + item.records.title_change[1]
                }
                if (item.content.includes('修改O目标周期')) {
                    item.content = $t('修改O目标周期') + ": " + item.records.time_change[0] + ' => ' + item.records.time_change[1]
                }
                if (item.content.includes('修改O目标状态')) {
                    item.content = $t('修改O目标状态') + ": " + $t(item.records.status_change[0]) + ' => ' + $t(item.records.status_change[1])
                }
                if (item.content.includes('修改对齐目标')) {
                    item.content = $t('修改对齐目标')
                }
                if (item.content.includes('OKR归档')) {
                    item.content = 'OKR ' + $t('归档')
                }
                if (item.content.includes('OKR取消归档')) {
                    item.content = 'OKR ' + $t('取消归档')
                }
                if (item.content.includes('重新分配负责人')) {
                    item.content = $t('重新分配负责人') + ": " + (item.records.user_change[0] || '-') + ' => ' + item.records.user_change[1]
                }
                if (item.content.includes('取消对齐目标')) {
                    let parent_title = ''
                    item.records.parent_title ? parent_title = ' => ' + item.records.parent_title : ''
                    item.content = $t('取消对齐目标') + ": " + item.records.title + parent_title
                }
                if (item.content.includes('修改KR标题')) {
                    item.content = $t('修改KR标题') + ": " + item.records.title_change[0] + ' => ' + item.records.title_change[1]
                }
                if (item.content.includes('修改KR周期')) {
                    item.content = $t('修改KR周期') + ": " + item.records.title + ' [ ' + item.records.time_change[0] + ' => ' + item.records.time_change[1] + ' ]'
                }
                if (item.content.includes('修改KR参与人')) {
                    item.content = $t('修改KR参与人') + ": " + item.records?.title
                }
                if (item.content.includes('修改KR进度')) {
                    item.content = $t('修改KR进度') + ": " + item.records.title + ' [ ' + item.records.progress_change[0] + '%' + ' => ' + item.records.progress_change[1] + '%' + ' ]'
                }
                if (item.content.includes('修改KR状态')) {
                    item.content = $t('修改KR状态') + ": " + item.records.title + ' [ ' + $t(item.records.progress_status_change[0]) + ' => ' + $t(item.records.progress_status_change[1]) + ' ]'
                }
                if (item.content.includes('修改KR信心指数')) {
                    item.content = $t('修改KR信心指数') + ": " + item.records.title + ' [ ' + item.records.confidence_change[0] + ' => ' + item.records.confidence_change[1] + ' ]'
                }
                if (item.content.includes('责任人打分')) {
                    item.content = $t('责任人打分') + ": " + item.records.title
                }
                if (item.content.includes('上级打分')) {
                    item.content = $t('上级打分') + ": " + item.records.title
                }
                if (item.content.includes('添加KR')) {
                    item.content = $t('添加') + " KR: " + item.records.title
                }
                if (item.content.includes('删除KR')) {
                    item.content = $t('删除') + " KR: " + item.records.title
                }
                logList.value.push(item)
            })


            logListLastPage.value = data.last_page
        })
            .catch(({ msg }) => {

            })
            .finally(() => {
                loadIngR.value = false
            })
    }
}

// 下一页
const nextReplayList = (e) => {
    // 重新请求数据
    if (!loadIng.value) {
        replayListPage.value++
        handleGetReplayList()
    }
}

// 复盘列表
const handleGetReplayList = () => {

    if (replayListLastPage.value >= replayListPage.value) {
        loadIngR.value = true
        getReplayList({
            id: detailData.value.id,
            page: replayListPage.value,
            page_size: 10,
        }).then(({ data }) => {
            (data.data || []).map(item => {
                replayList.value.push(item)
            })
            replayListLastPage.value = data.last_page
        })
            .catch(({ msg }) => {

            })
            .finally(() => {
                loadIngR.value = false
            })
    }
}

//编辑
const handleEdit = () => {
    emit('edit', utils.cloneJSON(detailData.value))
}

const closeModal = () => {
    emit('close')
}

//打开进度
const handleSchedule = (id, progress, progress_status, score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (score > -1) return message.error($t('KR已评分无法操作'))
    if (detailData.value.completed == '1') return message.error($t('O目标已完成无法操作'))
    if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
    degreeOfCompletionId.value = id
    degreeOfCompletionProgress.value = progress
    degreeOfCompletionProgressStatus.value = progress_status
    degreeOfCompletionShow.value = true
}

//关闭进度
const handleCloseDedree = (type, progress) => {
    if (type == 1) {
        if (progress == 100) {
            getDetail('openMark')
            openMarkId.value = degreeOfCompletionId.value
        } else {
            getDetail('')
        }
        AlignTargetRef.value?.getList()
        emit('upData', detailData.value.id)
    }
    degreeOfCompletionId.value = 0
    degreeOfCompletionProgress.value = 0
    degreeOfCompletionProgressStatus.value = 0
    degreeOfCompletionShow.value = false
}

//打开信心
const handleConfidence = (id, confidences, score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (score > -1) return message.error($t('KR已评分无法操作'))
    if (detailData.value.completed == '1') return message.error($t('O目标已完成无法操作'))
    if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
    confidencesId.value = id
    confidence.value = confidences
    confidenceShow.value = true
}

//关闭信心
const handleCloseConfidenes = (type) => {
    confidencesId.value = 0
    confidence.value = 0
    confidenceShow.value = false
    if (type == 1) {
        getDetail('')
    }
}

//打开评分
const handleMark = (id, scores, superior_score, progress, can_owner_update_score, can_superior_update_score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid == detailData.value.userid || (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && detailData.value.superior_user?.indexOf(userInfo.userid) != undefined)) {
        if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
        if (progress < 100) return message.error($t('KR进度尚未达到100%'))
        if (scores < 0 && detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && detailData.value.userid != userInfo.userid) return message.error($t('负责人未评分'))
        if (detailData.value.superior_user == null) return message.error($t('暂无上级'))
        markId.value = id
        score.value = scores
        superiorScore.value = superior_score
        canOwnerUpdateScore.value = can_owner_update_score
        canSuperiorUpdateScore.value = can_superior_update_score
        superiorUser.value = (detailData.value.superior_user[0] || 1)

        //自己评分的时候
        if (userInfo.userid == detailData.value.userid && scores < 0) {
            inputShow.value = true
        }
        //自己评完分的时候
        if (userInfo.userid == detailData.value.userid && scores > -1) {
            inputShow.value = false
        }
        //上级评分的时候
        if (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && superior_score < 0) {
            inputShow.value = true
        }
        //自己是负责人评完分的时候
        if (userInfo.userid == detailData.value.userid && scores > -1 && detailData.value.superior_user?.indexOf(userInfo.userid) != -1) {
            inputShow.value = false
        }
        //上级评完分的时候
        if (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && superior_score > -1) {
            inputShow.value = false
        }
        //评完分的时候
        if (scores > -1 && superior_score > -1) {
            inputShow.value = false
        }
        markShow.value = true
    } else {
        message.error($t('仅负责人和负责人上级可以操作！'))
    }
}

//关闭评分
const handleCloseMarks = (type) => {
    markId.value = 0
    score.value = 0
    superiorScore.value = 0
    markShow.value = false
    if (type == 1) {
        getDetail('')
    }
}

// 取消O
const handleCancel = () => {
    showPopover.value = false
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        showPopover.value = false
        return
    }
    loadIng.value = true
    okrCancel({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('修改成功'))
        emit('upData', detailData.value.id)
        getDetail('')
    })
        .catch(({ msg }) => {
            tipsContent.value = msg
            showModal.value = true
        })
        .finally(() => {
            showPopover.value = false
            loadIng.value = false
        })
}

const handleClosePopover = () => {
    setTimeout(() => {
        showPopover.value = false
    }, 10)
}

const handleWarningShow = (e) => {
    showPopover.value = false
    WarningShow.value = true
    if (e == 1) {
        OTitle.value = $t('删除')
        OContent.value = $t('确定要删除') + `【${detailData.value.title}】？`
        OType.value = e;
    }
    if (e == 2) {
        if (detailData.value.status == '1') {
            OTitle.value = $t('还原归档')
            OContent.value = $t('确定要还原') + `【${detailData.value.title}】？`
        } else {
            OTitle.value = $t('归档')
            OContent.value = $t('确定要归档') + `【${detailData.value.title}】？`
        }
        OType.value = e;
    }
}

// 弹窗处理
const handleSubmit = () => {
    if (OType.value == 1) {
        handleDelete()
    }
    if (OType.value == 2) {
        if (detailData.value.status == '1') {
            handleRestore()
        } else {
            handleArchive()
        }
    }
}



//归档
const handleArchive = () => {
    loadIng.value = true
    showPopover.value = false
    okrArchive({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('操作成功'))
        emit('getList', 1)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

//还原归档目标
const handleRestore = () => {
    loadIng.value = true
    showPopover.value = false
    okrArchiveRestore({
        id: detailData.value.id,
    }).then(({ data }) => {
        message.success($t('操作成功'))
        emit('getList', 1)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

// Tips弹窗处理
const handleTipsClose = (e) => {
    showModal.value = false;
    if (e == 1) {
        emit('close')
    }
}
// Tips弹窗处理
const handleTipsreset = () => {
    tipsIcon.value = 1;
    tipsClose.value = 0;
    tipsColor.value = 'text-danger-text'
}

//删除目标
const handleDelete = () => {
    loadIng.value = true
    okrDelete({
        id: detailData.value.id,
    }).then(({ data }) => {
        message.success($t('操作成功'))
        emit('close')
        emit('getList')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

// 取消
const handleUnalign = () => {
    emit('upData', detailData.value.id)
    getDetail('')
}

// 点击对齐目标跳转
const openDetail = (id, userid) => {
    emit('openDetail', id, userid)
    nextTick(() => {
        scrollbarRef.value?.scrollTo({ top: 0 })
        getDetail('')
        AlignTargetRef.value?.getList()
    })
}

// 打开讨论会话（在 DooTask 里打开对应会话）
const openComment = () => {
    if (!detailData.value.dialog_id) {
        return
    }
    openDialog(detailData.value.dialog_id).catch(() => {})
}

//添加复盘
const handleAddMultiple = () => {
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (detailData.value.score < 0) {
        return message.error( 'KR ' + $t('评分未完成'))
    }
    globalStore.$patch((state) => {
        state.addMultipleData = detailData.value
        state.addMultipleShow = true
    })
}


//查看复盘
const handleCheckMultiple = (id) => {
    globalStore.$patch((state) => {
        state.multipleId = id
        state.addMultipleShow = true
    })
}


// 选人字段（UserSelectField）选择完成后回填参与人
const onParticipantChange = (item, index, ids) => {
    const value = (ids || []).join(',')
    if (item.participant != value) {
        item.participant = value
        participantChange(item, index)
    }
}

// KR 参与人 id 数组（供 UserSelectField 显示）
const participantIds = (item) => {
    return (item.participant || '').split(',').map((h) => Number(h)).filter((v) => v !== 0)
}

// 当前用户是否可编辑该 KR 的参与人
const participantDisabled = (item) => {
    return userInfo.userid != detailData.value.userid
        || detailData.value.canceled == '1'
        || detailData.value.completed == '1'
        || item.score > -1
        || item.superior_score > -1
}


//更新参与人
const participantChange = (item, index) => {
    if (detailData.value.key_results[index].score > -1 || detailData.value.key_results[index].superior_score > -1) {
        return
    }
    const upData = {
        participant: item.participant,
        id: item.id,
    }
    loadIng.value = true
    participantUpdate(upData)
        .then(({ msg }) => {
            message.success($t('修改成功'))
            getDetail('')
        })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}


//超期判断
const within24Hours = (date) => {
    let time = utils.GoDateHMS(date)
    return Number(utils.Date(time, true)) - nowTime.value < (86400 * 7)
}

const expiresFormat = (date) => {
    const Dates = new Date(utils.TimeHandle(date));
    const timestamp = Dates.getTime();
    return webTs.countDownFormat(timestamp, nowTime.value)
}


const isOverdue = (item) => {
    let time = utils.GoDateHMS(item.end_at)
    return Number(utils.Date(time, true)) < nowTime.value;
}


//添加对齐目标
const submitSelectAlignment = (e) => {
    const upData = {
        align_objective: e.join(','),
        id: detailData.value.id,
    }
    loadIng.value = true
    alignUpdate(upData)
        .then(({ msg }) => {
            message.success($t('修改成功'))
            emit('upData', detailData.value.id)
            getDetail('')
            AlignTargetRef.value?.getList()
        })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}

//颜色判断
const colorStatus = (color) => {
    let result = ''
    if (color == 1 || color == 0) {
        result = 'var(--brand)'
    }
    if (color == 2) {
        result = 'var(--warning)'
    }
    if (color == 3) {
        result = 'var(--danger)'
    }
    return result
}

// 卸载
window.addEventListener('apps-unmount', function () {
    closeDrawer()
})

onBeforeUnmount(() => {
    closeDrawer()
})

// 关闭
const closeDrawer = () => {
    nextTick(() => {
        navActive.value = 4
        detailData.value = {};
        loadIng.value = true;
    })

}

const pStatus = (p) => {
    return p == 'P0' ? 'span-1' : p == 'P1' ? 'span-2' : 'span-3'
}

watch(() => props.show, (newValue) => {
    if (newValue) {
        getDetail('first')
    }
}, { immediate: true })

watch(() => props.id, (newValue) => {
    if (newValue) {
        getDetail('')
    }
})




onMounted(async () => {
    nowTime.value = utils.Time();
    nowInterval.value = setInterval(() => {
        nowTime.value = utils.Time();
    }, 1000);
})

onUnmounted(() => {
    clearInterval(nowInterval.value);
})

defineExpose({
    getDetail,
    closeDrawer,
    handleEdit,
    handleCancel,
    handleFollowOkr,
    handleWarningShow,
})
</script>

<style lang="less" scoped>
.okr-detail {
    // 左右边距：窄屏同页面（胶囊离右边的距离），宽屏 24
    --okr-detail-gutter: 24px;
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--canvas);

    @media (max-width: 767px) {
        --okr-detail-gutter: var(--capsule-right, 16px);
    }
}

// 标题栏 32 高、与胶囊同中线；右边让出胶囊再留 12（没有胶囊时上边距 12、右边不让）
.okr-detail-bar {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: 4px;
    height: 32px;
    box-sizing: content-box;
    margin-top: calc(var(--capsule-top, 28px) + var(--capsule-height, 0px) / 2 - 16px);
    margin-bottom: 8px;
    padding-left: calc(var(--okr-detail-gutter) - 6px);
    padding-right: calc(var(--capsule-right, 0px) + var(--capsule-width, -12px) + 12px);

    @media (max-width: 767px) {
        padding-left: calc(var(--okr-detail-gutter) - 8px);
    }
}

.okr-detail-bar-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    cursor: pointer;

    &:hover {
        background: var(--fill-hover);
    }

    &:disabled {
        color: var(--text-4);
        cursor: not-allowed;
    }
}

.okr-detail-bar-title {
    flex: 1;
    width: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;

    // 没有关闭按钮时文字和下面的内容对齐
    &--single {
        padding-left: 6px;

        @media (max-width: 767px) {
            padding-left: 8px;
        }
    }
}

.okr-detail-menu {
    display: flex;
    flex-direction: column;
    min-width: 96px;

    p {
        padding: 6px 0;
        cursor: pointer;
    }
}

.okr-detail-content {
    position: relative;
    padding: 4px var(--okr-detail-gutter) calc(var(--navigation-bar-height, 0px) + 24px);
}

.okr-detail-title {
    margin: 12px 0 16px;
    font-size: 20px;
    line-height: 1.4;
    font-weight: 600;
    color: var(--text);
    word-break: break-all;

    @media (max-width: 767px) {
        font-size: 18px;
        margin-right: 72px;
    }
}

.okr-detail-priority {
    @apply inline-flex items-center px-6 mr-8 rounded-full text-12 font-medium text-white;
    height: 20px;
    vertical-align: 3px;
}

.span-1 {
    @apply bg-danger;
}

.span-2 {
    @apply bg-warning;
}

.span-3 {
    @apply bg-info;
}

.okr-detail-meta {
    display: grid;
    grid-template-columns: 88px 1fr;
    // 值换行时键名对齐第一行；行高同标签高度
    align-items: start;
    row-gap: 8px;
    line-height: 24px;
    font-size: 14px;
    color: var(--text-2);
}

.okr-detail-meta-key {
    color: var(--text-3);
}

.okr-detail-section {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 24px 0 10px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
}

.okr-detail-section-count {
    font-size: 13px;
    font-weight: 400;
    color: var(--text-3);
}

.okr-detail-kr {
    padding: 14px 16px 0;
    border-radius: 16px;
    background: var(--block);
}

// 进度 / 信心 / 评分三格
.okr-detail-kr-actions {
    display: flex;
    margin-top: 12px;
    border-top: 1px solid var(--separator);

    > div {
        position: relative;
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 38px;
        font-size: 12px;
        color: var(--text-2);
        cursor: pointer;

        & + div::before {
            content: "";
            position: absolute;
            left: 0;
            top: 10px;
            bottom: 10px;
            width: 1px;
            background: var(--separator);
        }
    }
}

.okr-detail-kr-ring {
    width: 15px;
    margin-top: -7px;
}

.okr-detail-link {
    display: inline-flex;
    align-items: center;
    font-size: 14px;
    color: var(--primary-text);
    cursor: pointer;
}

.okr-detail-empty {
    padding: 32px 0;
    text-align: center;
    font-size: 13px;
    color: var(--text-3);
}

.okr-detail-more {
    padding: 16px 0;
    text-align: center;
    font-size: 12px;
    color: var(--text-3);
    cursor: pointer;
}

:deep(.n-button--error-type) {
    @apply bg-brand;
}
</style>
