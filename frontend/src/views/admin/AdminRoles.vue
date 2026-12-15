<template>
  <div class="admin-roles-page">
    <div class="page-head">
      <div>
        <h2>角色与人员</h2>
        <p class="lead">为运营人员分配独立角色；分配后下一次请求即按新权限生效，变更写入审计日志。</p>
      </div>
      <a-button :loading="loading" @click="loadAll">刷新</a-button>
    </div>

    <a-card :bordered="false" class="role-card">
      <a-table :columns="roleColumns" :data-source="roles" :pagination="false" row-key="roleId" size="small" />
    </a-card>

    <a-card :bordered="false" class="member-card">
      <div class="member-toolbar">
        <a-input-search v-model:value="keyword" placeholder="手机号或昵称" allow-clear enter-button
                        :loading="loading" @search="loadUsers" />
      </div>
      <a-table :columns="userColumns" :data-source="users" :loading="loading" row-key="userId"
               :pagination="{ pageSize: 10, showSizeChanger: false }" size="small">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'role'">
            <a-select v-model:value="draftRole[record.userId]" size="small" style="width: 150px">
              <a-select-option v-for="r in roles" :key="r.roleCode" :value="r.roleCode">
                {{ r.roleName }}（{{ r.roleCode }}）
              </a-select-option>
            </a-select>
          </template>
          <template v-else-if="column.key === 'action'">
            <a-button type="link" size="small" :loading="assigning === record.userId"
                      @click="assign(record)">分配角色</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { adminApi } from '../../api'

const loading = ref(false)
const assigning = ref(null)
const roles = ref([])
const users = ref([])
const keyword = ref('')
const draftRole = ref({})

const roleColumns = [
  { title: 'ID', dataIndex: 'roleId', key: 'roleId', width: 80 },
  { title: '角色编码', dataIndex: 'roleCode', key: 'roleCode', width: 180 },
  { title: '角色名称', dataIndex: 'roleName', key: 'roleName' }
]
const userColumns = [
  { title: '用户ID', dataIndex: 'userId', key: 'userId', width: 90 },
  { title: '手机号（脱敏）', dataIndex: 'phone', key: 'phone', width: 150 },
  { title: '昵称', dataIndex: 'nickname', key: 'nickname' },
  { title: '当前角色', key: 'role', width: 180 },
  { title: '操作', key: 'action', width: 110 }
]

async function loadRoles() {
  roles.value = (await adminApi.roles()) || []
}
async function loadUsers() {
  users.value = (await adminApi.users(keyword.value?.trim() || undefined)) || []
  const next = {}
  for (const u of users.value) next[u.userId] = u.roleCode
  draftRole.value = next
}
async function loadAll() {
  loading.value = true
  try {
    await Promise.all([loadRoles(), loadUsers()])
  } catch (e) {
    message.error(e?.bizBody?.message || '角色/人员加载失败')
  } finally {
    loading.value = false
  }
}
function assign(user) {
  const roleCode = draftRole.value[user.userId]
  if (!roleCode || roleCode === user.roleCode) {
    message.info('请选择不同于当前角色的新角色')
    return
  }
  Modal.confirm({
    title: '确认分配角色',
    content: `将用户 #${user.userId}（${user.nickname || user.phone}）从 ${user.roleCode} 调整为 ${roleCode}？变更将写入审计日志。`,
    okText: '确认分配',
    cancelText: '取消',
    async onOk() {
      assigning.value = user.userId
      try {
        await adminApi.assignRole(user.userId, roleCode)
        message.success('角色已分配，下一次请求生效')
        await loadUsers()
      } catch (e) {
        message.error(e?.bizBody?.message || '角色分配失败')
        throw e
      } finally {
        assigning.value = null
      }
    }
  })
}

onMounted(loadAll)
</script>

<style scoped>
.admin-roles-page { padding: 4px 0; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.page-head h2 { margin: 0 0 6px; color: var(--ll-ink, #13233a); }
.lead { margin: 0; color: var(--ll-gray, #667085); font-size: 13px; }
.role-card { margin-bottom: 16px; border-radius: 14px; }
.member-card { border-radius: 14px; }
.member-toolbar { display: flex; justify-content: flex-end; margin-bottom: 12px; }
.member-toolbar :deep(.ant-input-search) { max-width: 360px; }
@media (max-width: 640px) {
  .page-head { flex-direction: column; }
  .member-toolbar { justify-content: stretch; }
  .member-toolbar :deep(.ant-input-search) { max-width: none; }
}
</style>
