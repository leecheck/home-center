<template>
  <div class="card floating" id="download">
    <div class="card-title">
      <h2>{{ t("prompts.download") }}</h2>
    </div>
    <div class="card-content original-download-content">
      <section v-if="entries.length" aria-labelledby="original-download-title">
        <h3 id="original-download-title">{{ t("prompts.originalTitle") }}</h3>
        <p>{{ t("prompts.originalDescription", { count: entries.length }) }}</p>
        <button
          id="focus-prompt"
          class="button button--block"
          :disabled="busy || !remaining"
          @click="start"
        >
          {{ t("prompts.originalStart", { count: remaining }) }}
        </button>
        <button v-if="busy" class="button button--block" @click="stop">
          {{ t("prompts.originalStop") }}
        </button>
        <p class="original-download-note">{{ t("prompts.originalNotice") }}</p>
        <p role="status" aria-live="polite">
          {{
            t("prompts.originalProgress", {
              sent,
              total: entries.length,
              failed,
            })
          }}
        </p>
        <ul class="original-download-list">
          <li v-for="entry in entries" :key="entry.file.path">
            <div class="original-download-file">
              <span class="original-download-name">{{ entry.file.name }}</span>
              <small>{{ t(`prompts.originalState_${entry.state}`) }}</small>
            </div>
            <a
              class="original-download-link"
              :href="getDownloadURL(entry.file, false)"
              :download="entry.file.name"
              :aria-label="`${t('prompts.originalSingle')} ${entry.file.name}`"
              >{{ t("prompts.originalSingle") }}</a
            >
          </li>
        </ul>
      </section>
      <details :open="!entries.length" class="archive-download">
        <summary>{{ t("prompts.originalArchive") }}</summary>
        <p>{{ t("prompts.downloadMessage") }}</p>
        <button
          v-for="(ext, format, index) in formats"
          :id="!entries.length && index === 0 ? 'focus-prompt' : undefined"
          :key="format"
          class="button button--block"
          :disabled="busy"
          @click="layoutStore.currentPrompt?.confirm(format)"
        >
          {{ ext }}
        </button>
      </details>
    </div>
    <div class="card-action">
      <button class="button button--flat" @click="close">
        {{ t("buttons.close") }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useLayoutStore } from "@/stores/layout";
import { getDownloadURL } from "@/api/files";
import { fetchURL, removePrefix } from "@/api/utils";
import {
  runDownloadQueue,
  type DownloadState,
} from "@/utils/individual-download";

const layoutStore = useLayoutStore();
const { t } = useI18n();
const entries = ref<{ file: ResourceItem; state: DownloadState }[]>([]);
const busy = ref(false);
let controller: AbortController | undefined;
const sent = computed(
  () => entries.value.filter((entry) => entry.state === "sent").length
);
const failed = computed(
  () => entries.value.filter((entry) => entry.state === "failed").length
);
const remaining = computed(() => entries.value.length - sent.value);
const stop = () => controller?.abort();
const close = () => {
  stop();
  layoutStore.closeHovers();
};

watch(
  () => layoutStore.currentPrompt,
  (prompt) => {
    stop();
    if (prompt?.prompt === "download") {
      const images: ResourceItem[] = prompt.props?.images ?? [];
      entries.value = images.map((file) => ({ file, state: "pending" }));
    }
  },
  { immediate: true }
);
onBeforeUnmount(stop);
onDeactivated(stop);

async function downloadOriginal(file: ResourceItem, signal: AbortSignal) {
  const response = await fetchURL(`/api/raw${removePrefix(file.url)}`, {
    signal,
  });
  const blob = await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
    // Give the browser time to start reading before releasing this original.
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

async function start() {
  if (busy.value) return;
  controller = new AbortController();
  busy.value = true;
  try {
    await runDownloadQueue(
      entries.value.filter((entry) => entry.state !== "sent"),
      (entry, signal) => downloadOriginal(entry.file, signal),
      controller.signal,
      (entry, state) => {
        entry.state = state;
      }
    );
  } finally {
    busy.value = false;
  }
}

const formats = {
  zip: "zip",
  tar: "tar",
  targz: "tar.gz",
  tarbz2: "tar.bz2",
  tarxz: "tar.xz",
  tarlz4: "tar.lz4",
  tarsz: "tar.sz",
  tarbr: "tar.br",
  tarzst: "tar.zst",
};
</script>

<style scoped>
#download.card.floating {
  top: calc(50% - 2rem);
  max-height: calc(100dvh - 6rem);
  width: 34em;
  max-width: calc(100vw - 2rem);
}
.original-download-content {
  max-height: calc(100dvh - 16rem);
  overflow-y: auto;
}
.original-download-content h3 {
  margin-top: 0;
}
.original-download-note {
  font-size: 0.9em;
  line-height: 1.6;
}
.original-download-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.original-download-list li {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.65rem 0;
  border-bottom: 1px solid #9994;
}
.original-download-file {
  flex: 1;
  min-width: 0;
}
.original-download-name {
  display: block;
  overflow-wrap: anywhere;
}
.original-download-file small {
  display: block;
  margin-top: 0.3rem;
}
.original-download-link {
  flex-shrink: 0;
  padding: 0.65rem 0.25rem;
}
.archive-download {
  margin-top: 1rem;
}
.archive-download summary {
  cursor: pointer;
  padding: 0.5rem 0;
}
@media (max-width: 480px) {
  #download .card-content {
    padding: 1rem;
  }
}
</style>
