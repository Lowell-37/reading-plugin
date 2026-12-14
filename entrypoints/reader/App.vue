<script setup lang="ts">
import { ref } from 'vue'
import { useMigrationStore } from './stores/migration'
import type { PdfSessionHost } from './pdf-session-dependencies'
import MigrationErrorView from './components/MigrationErrorView.vue'
import OverlayControls from './components/OverlayControls.vue'
import ReaderWorkspace from './components/ReaderWorkspace.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import ToolsPanel from './components/ToolsPanel.vue'
import TopBar from './components/TopBar.vue'
import WelcomeLibrary from './components/WelcomeLibrary.vue'

const migration = useMigrationStore()
const workspace = ref<InstanceType<typeof ReaderWorkspace> | null>(null)

function getPdfHost(): PdfSessionHost | null {
  return workspace.value?.getPdfHost() ?? null
}

defineExpose({ getPdfHost })
</script>

<template>
  <MigrationErrorView v-if="migration.status === 'failed'" />
  <template v-else>
    <TopBar />
    <WelcomeLibrary />
    <ReaderWorkspace ref="workspace" />
    <SettingsPanel />
    <ToolsPanel />
    <OverlayControls />
  </template>
</template>

<style>
#app { height: 100%; }
</style>
