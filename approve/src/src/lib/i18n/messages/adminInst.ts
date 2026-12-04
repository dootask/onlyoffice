import type { MsgEntry } from './entry'

export const adminInst = {
  'adminInst.title': { zh: '审批管理', en: 'Approval Management' },
  'adminInst.emptyHint': {
    zh: '暂无符合条件的审批',
    en: 'No matching approvals',
  },
  'adminInst.adminOnly': {
    zh: '仅审批管理员可操作',
    en: 'Approval administrators only',
  },
  'adminInst.void': { zh: '作废审批', en: 'Void Approval' },
  'adminInst.voided': { zh: '已作废', en: 'Voided' },
  'adminInst.voidEvent': { zh: '作废了审批', en: 'Voided the approval' },
  'adminInst.confirm': {
    zh: '确认作废“{title}”？作废后不能恢复流转，表单、附件与审批历史仍会保留。',
    en: 'Void "{title}"? This cannot be resumed. The form, attachments and approval history will be retained.',
  },
  'adminInst.confirmApproved': {
    zh: '确认作废已通过的“{title}”？作废后该审批将失效并通知相关人员，表单、附件与原审批历史仍会保留。',
    en: 'Void the approved request "{title}"? It will be marked invalid and related people will be notified. The form, attachments and approval history will be retained.',
  },
  'adminInst.reason': { zh: '作废原因', en: 'Reason for voiding' },
  'adminInst.delete': { zh: '删除审批', en: 'Delete Approval' },
  'adminInst.deleteConfirm': {
    zh: '确认彻底删除“{title}”？删除后不可恢复，关联的审批记录、评论和附件将一并清理。',
    en: 'Permanently delete "{title}"? This cannot be undone and will remove all approval records, comments, and attachments.',
  },
  'adminInst.deleted': { zh: '审批单已删除', en: 'Approval deleted' },
  'adminInst.deleteStatusOnly': {
    zh: '仅可删除已作废、已撤回或已驳回的审批单',
    en: 'Only voided, withdrawn, or rejected approvals can be deleted',
  },
  'adminInst.effectiveTotal': {
    zh: '有效审批总数',
    en: 'Total Non-Voided Approvals',
  },
  'adminInst.exportDefault': {
    zh: '默认不含已作废审批',
    en: 'Voided approvals excluded by default',
  },
  'engine.voidUnfinishedOnly': {
    zh: '只能作废审批中或已通过的审批，请刷新后重试',
    en: 'Only in-progress or approved requests can be voided. Refresh and try again.',
  },
  'engine.voidReasonRequired': {
    zh: '请填写作废原因，最多 1000 个字符',
    en: 'A reason is required (maximum 1,000 characters).',
  },
} satisfies Record<string, MsgEntry>
